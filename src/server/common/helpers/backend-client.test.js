import Joi from 'joi'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, expectTypeOf, vi } from 'vitest'

import { config } from '#config/config.js'
import { it } from '#vite/fixtures/server.js'

import { backend, strictly } from './backend-client.js'
import { toBackendToken } from './backend-token.js'

/**
 * @import { Readable } from 'node:stream'
 * @import { SetupServer } from 'msw/node'
 */

/**
 * @typedef {ReturnType<typeof backend>} Backend
 */

vi.mock(import('@defra/hapi-tracing'), () => ({
  withTraceId: vi.fn((headerName, headers = {}) => {
    headers[headerName] = 'mock-trace-id-1'
    return headers
  }),
  tracing: {
    plugin: {}
  }
}))

const backendUrl = config.get('eprBackendUrl')
const token = toBackendToken('a-token')

/**
 * @param {SetupServer} msw
 * @param {'get' | 'post' | 'put' | 'patch' | 'delete'} method
 */
const recordRequests = (msw, method) => {
  /**
   * @type {{
   *   accept: string | null,
   *   authorization: string | null,
   *   body: string,
   *   contentType: string | null,
   *   traceId: string | null
   * }[]}
   */
  const requests = []

  msw.use(
    http[method](`${backendUrl}/v1/thing`, async ({ request }) => {
      requests.push({
        accept: request.headers.get('accept'),
        authorization: request.headers.get('authorization'),
        body: await request.text(),
        contentType: request.headers.get('content-type'),
        traceId: request.headers.get('x-cdp-request-id')
      })
      return new HttpResponse(null, { status: 204 })
    })
  )

  return requests
}

describe('backend-client', () => {
  describe(backend, () => {
    describe('requests', () => {
      it.for([
        {
          description: 'get with no body or content-type',
          method: /** @type {const} */ ('get'),
          call: (/** @type {Backend} */ api) => api.get('/v1/thing'),
          body: '',
          contentType: null
        },
        {
          description: 'post the body as json with a json content-type',
          method: /** @type {const} */ ('post'),
          call: (/** @type {Backend} */ api) =>
            api.post('/v1/thing', { name: 'a thing' }),
          body: '{"name":"a thing"}',
          contentType: 'application/json'
        },
        {
          description: 'post no body or content-type when none is given',
          method: /** @type {const} */ ('post'),
          call: (/** @type {Backend} */ api) => api.post('/v1/thing'),
          body: '',
          contentType: null
        },
        {
          description: 'put the body as json with a json content-type',
          method: /** @type {const} */ ('put'),
          call: (/** @type {Backend} */ api) =>
            api.put('/v1/thing', { name: 'a thing' }),
          body: '{"name":"a thing"}',
          contentType: 'application/json'
        },
        {
          description: 'patch the body as json with a json content-type',
          method: /** @type {const} */ ('patch'),
          call: (/** @type {Backend} */ api) =>
            api.patch('/v1/thing', { name: 'a thing' }),
          body: '{"name":"a thing"}',
          contentType: 'application/json'
        },
        {
          description: 'delete with no body or content-type',
          method: /** @type {const} */ ('delete'),
          call: (/** @type {Backend} */ api) => api.delete('/v1/thing'),
          body: '',
          contentType: null
        }
      ])(
        'should $description, carrying the token, the trace id and asking for json',
        async ({ method, call, body, contentType }, { msw }) => {
          const requests = recordRequests(msw, method)

          await call(backend(token))

          expect(requests).toStrictEqual([
            {
              accept: 'application/json',
              authorization: 'Bearer a-token',
              body,
              contentType,
              traceId: 'mock-trace-id-1'
            }
          ])
        }
      )

      it('should ask for the media type a call names', async ({ msw }) => {
        const requests = recordRequests(msw, 'get')

        await backend(token).get('/v1/thing', {
          accept: 'application/vnd.api+json'
        })

        expect(requests).toMatchObject([{ accept: 'application/vnd.api+json' }])
      })

      it('should give up on a call that outlasts its timeout', async ({
        msw
      }) => {
        msw.use(
          http.get(`${backendUrl}/v1/thing`, async () => {
            await delay('infinite')
            return HttpResponse.json({})
          })
        )

        await expect(
          backend(token).get('/v1/thing', { timeout: 10 })
        ).rejects.toMatchObject({
          output: { statusCode: 500 },
          code: 'external_fetch_failed'
        })
      })
    })

    describe('responses', () => {
      it.for([
        {
          description: 'the json body',
          response: () => HttpResponse.json({ id: 'thing-1' }),
          expected: { id: 'thing-1' }
        },
        {
          description: 'a JSON:API body',
          response: () =>
            HttpResponse.json(
              { data: { id: 'thing-1' } },
              { headers: { 'content-type': 'application/vnd.api+json' } }
            ),
          expected: { data: { id: 'thing-1' } }
        },
        {
          description: 'undefined when there is no json body',
          response: () => new HttpResponse(null, { status: 204 }),
          expected: undefined
        }
      ])(
        'should resolve to $description',
        async ({ response, expected }, { msw }) => {
          msw.use(http.get(`${backendUrl}/v1/thing`, response))

          await expect(backend(token).get('/v1/thing')).resolves.toStrictEqual(
            expected
          )
        }
      )

      it.for([
        {
          description: 'its json body',
          response: () =>
            HttpResponse.json({ code: 'thing_stale' }, { status: 409 }),
          expected: { statusCode: 409, payload: { code: 'thing_stale' } }
        },
        {
          description: 'its JSON:API error document',
          response: () =>
            HttpResponse.json(
              { errors: [{ status: '404', code: 'not-found' }] },
              {
                status: 404,
                headers: { 'content-type': 'application/vnd.api+json' }
              }
            ),
          expected: {
            statusCode: 404,
            payload: { errors: [{ status: '404', code: 'not-found' }] }
          }
        },
        {
          description: 'no body',
          response: () => new HttpResponse(null, { status: 503 }),
          expected: { statusCode: 503 }
        }
      ])(
        'should reject with the backend status and $description',
        async ({ response, expected }, { msw }) => {
          msw.use(http.get(`${backendUrl}/v1/thing`, response))

          await expect(backend(token).get('/v1/thing')).rejects.toMatchObject({
            isBoom: true,
            output: expected
          })
        }
      )

      it.for([302, 304])(
        'should reject as a bad gateway a %s',
        async (status, { msw }) => {
          msw.use(
            http.get(
              `${backendUrl}/v1/thing`,
              () => new HttpResponse(null, { status })
            )
          )

          await expect(backend(token).get('/v1/thing')).rejects.toMatchObject({
            output: { statusCode: 502 },
            code: 'external_fetch_failed',
            event: {
              action: 'external_fetch',
              reason: `backend_responded_${status}`
            }
          })
        }
      )

      it('should reject as an internal fetch failure carrying the cause when the backend is unreachable', async ({
        msw
      }) => {
        msw.use(http.get(`${backendUrl}/v1/thing`, () => HttpResponse.error()))

        await expect(backend(token).get('/v1/thing')).rejects.toMatchObject({
          isBoom: true,
          output: { statusCode: 500 },
          code: 'external_fetch_failed',
          message: 'Failed to fetch from url: http://epr-backend.test/v1/thing',
          event: {
            action: 'external_fetch',
            reason: 'type=TypeError code=unknown'
          },
          cause: expect.any(TypeError)
        })
      })

      it.for([
        { description: 'an ok response', status: 200 },
        { description: 'a refusal', status: 409 }
      ])(
        'should reject as an internal fetch failure when $description carries malformed json',
        async ({ status }, { msw }) => {
          msw.use(
            http.get(
              `${backendUrl}/v1/thing`,
              () =>
                new HttpResponse('{', {
                  status,
                  headers: { 'content-type': 'application/json' }
                })
            )
          )

          await expect(backend(token).get('/v1/thing')).rejects.toMatchObject({
            isBoom: true,
            output: { statusCode: 500 },
            code: 'external_fetch_failed',
            message:
              'Failed to fetch from url: http://epr-backend.test/v1/thing',
            event: {
              action: 'external_fetch',
              reason: 'type=SyntaxError code=unknown'
            },
            cause: expect.any(SyntaxError)
          })
        }
      )
    })

    describe('options', () => {
      class Mapped extends Error {}

      /** @type {(error: unknown) => never} */
      const mapToMapped = (error) => {
        throw new Mapped('mapped', { cause: error })
      }

      it('should resolve to what parse makes of the body', async ({ msw }) => {
        msw.use(
          http.get(`${backendUrl}/v1/thing`, () =>
            HttpResponse.json({ id: 'thing-1' })
          )
        )

        const result = await backend(token).get('/v1/thing', {
          parse: (payload) => ({ parsed: payload })
        })

        expect(result).toStrictEqual({ parsed: { id: 'thing-1' } })
      })

      it('should parse the body a write answers with', async ({ msw }) => {
        msw.use(
          http.post(`${backendUrl}/v1/thing`, () =>
            HttpResponse.json({ id: 'thing-1' }, { status: 201 })
          )
        )

        const result = await backend(token).post(
          '/v1/thing',
          { name: 'a thing' },
          { parse: (payload) => ({ parsed: payload }) }
        )

        expect(result).toStrictEqual({ parsed: { id: 'thing-1' } })
      })

      it('should reject with what onError maps the failure to', async ({
        msw
      }) => {
        msw.use(
          http.get(
            `${backendUrl}/v1/thing`,
            () => new HttpResponse(null, { status: 404 })
          )
        )

        await expect(
          backend(token).get('/v1/thing', { onError: mapToMapped })
        ).rejects.toBeInstanceOf(Mapped)
      })

      it('should reject with what the client onError maps the failure to', async ({
        msw
      }) => {
        msw.use(
          http.delete(
            `${backendUrl}/v1/thing`,
            () => new HttpResponse(null, { status: 404 })
          )
        )

        await expect(
          backend(token, { onError: mapToMapped }).delete('/v1/thing')
        ).rejects.toBeInstanceOf(Mapped)
      })

      it('should prefer the call onError over the client onError', async ({
        msw
      }) => {
        class Other extends Error {}
        msw.use(
          http.get(
            `${backendUrl}/v1/thing`,
            () => new HttpResponse(null, { status: 404 })
          )
        )

        await expect(
          backend(token, { onError: mapToMapped }).get('/v1/thing', {
            onError: () => {
              throw new Other()
            }
          })
        ).rejects.toBeInstanceOf(Other)
      })

      it('should type each call by its parse, its caller, or as void for writes', () => {
        const api = backend(token)

        /** @returns {Promise<{ id: string }>} */
        const fetchThing = () => api.get('/v1/thing')

        expectTypeOf(() =>
          api.get('/v1/thing', { parse: () => ({ count: 1 }) })
        ).returns.resolves.toEqualTypeOf({ count: 1 })
        expectTypeOf(fetchThing).returns.resolves.toEqualTypeOf({ id: '' })
        expectTypeOf(() => api.get('/v1/thing')).returns.resolves.toBeUnknown()
        expectTypeOf(() =>
          api.post('/v1/thing', {})
        ).returns.resolves.toBeVoid()
        expectTypeOf(() => api.delete('/v1/thing')).returns.resolves.toBeVoid()
      })

      it('should take only a backend token', () => {
        expectTypeOf(backend).toBeCallableWith(token)
        expectTypeOf(backend).parameter(0).not.toEqualTypeOf(String(token))
      })

      it.for([
        {
          description: 'encoding each value',
          query: { page: 2, search: 'acme & co' },
          search: '?page=2&search=acme+%26+co'
        },
        {
          description: 'leaving out undefined values',
          query: { page: 1, search: undefined },
          search: '?page=1'
        },
        {
          description: 'keeping an empty string as given',
          query: { page: 1, search: '' },
          search: '?page=1&search='
        },
        {
          description: 'sending none when every value is undefined',
          query: { year: undefined },
          search: ''
        }
      ])(
        'should send the query, $description',
        async ({ query, search }, { msw }) => {
          /** @type {string[]} */
          const searches = []
          msw.use(
            http.get(`${backendUrl}/v1/thing`, ({ request }) => {
              searches.push(new URL(request.url).search)
              return new HttpResponse(null, { status: 204 })
            })
          )

          await backend(token).get('/v1/thing', { query })

          expect(searches).toStrictEqual([search])
        }
      )

      it('should map a parse failure through onError', async ({ msw }) => {
        msw.use(http.get(`${backendUrl}/v1/thing`, () => HttpResponse.json({})))

        await expect(
          backend(token).get('/v1/thing', {
            parse: () => {
              throw new Error('unparseable')
            },
            onError: mapToMapped
          })
        ).rejects.toBeInstanceOf(Mapped)
      })

      it("should send the call's content type and If-Match", async ({
        msw
      }) => {
        /** @type {{ contentType: string | null, ifMatch: string | null }[]} */
        const requests = []
        msw.use(
          http.post(`${backendUrl}/v1/thing`, ({ request }) => {
            requests.push({
              contentType: request.headers.get('content-type'),
              ifMatch: request.headers.get('if-match')
            })
            return new HttpResponse(null, { status: 204 })
          })
        )

        await backend(token).post(
          '/v1/thing',
          { data: { type: 'things' } },
          { contentType: 'application/vnd.api+json', ifMatch: '"6"' }
        )

        expect(requests).toStrictEqual([
          { contentType: 'application/vnd.api+json', ifMatch: '"6"' }
        ])
      })

      it('should send no If-Match unless the call gives one', async ({
        msw
      }) => {
        /** @type {(string | null)[]} */
        const ifMatches = []
        msw.use(
          http.post(`${backendUrl}/v1/thing`, ({ request }) => {
            ifMatches.push(request.headers.get('if-match'))
            return new HttpResponse(null, { status: 204 })
          })
        )

        await backend(token).post('/v1/thing', {})

        expect(ifMatches).toStrictEqual([null])
      })
    })

    describe('getWithVersion', () => {
      it('should read the body with the version its ETag gives', async ({
        msw
      }) => {
        msw.use(
          http.get(`${backendUrl}/v1/thing`, () =>
            HttpResponse.json({ amount: 5 }, { headers: { etag: '"7"' } })
          )
        )

        const result = await backend(token).getWithVersion('/v1/thing')

        expect(result).toStrictEqual({ body: { amount: 5 }, version: '"7"' })
      })

      it('should give the body to parse', async ({ msw }) => {
        msw.use(
          http.get(`${backendUrl}/v1/thing`, () =>
            HttpResponse.json({ amount: 5 }, { headers: { etag: '"7"' } })
          )
        )

        const result = await backend(token).getWithVersion('/v1/thing', {
          parse: (payload) => ({ parsed: payload })
        })

        expect(result).toStrictEqual({
          body: { parsed: { amount: 5 } },
          version: '"7"'
        })
      })

      it('should reject as a bad gateway when the backend gives no ETag', async ({
        msw
      }) => {
        msw.use(
          http.get(`${backendUrl}/v1/thing`, () =>
            HttpResponse.json({ amount: 5 })
          )
        )

        await expect(
          backend(token).getWithVersion('/v1/thing')
        ).rejects.toMatchObject({
          isBoom: true,
          output: { statusCode: 502 },
          message: `Backend gave no version for: ${backendUrl}/v1/thing`
        })
      })

      it('should reject with the refusal the backend answers', async ({
        msw
      }) => {
        msw.use(
          http.get(
            `${backendUrl}/v1/thing`,
            () => new HttpResponse(null, { status: 404 })
          )
        )

        await expect(
          backend(token).getWithVersion('/v1/thing')
        ).rejects.toMatchObject({ isBoom: true, output: { statusCode: 404 } })
      })
    })

    describe('redirect', () => {
      it('should resolve to where the backend redirects without following it', async ({
        msw
      }) => {
        msw.use(
          http.get(
            `${backendUrl}/v1/file`,
            () =>
              new HttpResponse(null, {
                status: 302,
                headers: { location: 'https://storage/signed' }
              })
          )
        )

        await expect(backend(token).redirect('/v1/file')).resolves.toBe(
          'https://storage/signed'
        )
      })

      it.for([404, 403])(
        'should reject a %s as that status rather than a gateway fault',
        async (status, { msw }) => {
          msw.use(
            http.get(
              `${backendUrl}/v1/file`,
              () => new HttpResponse(null, { status })
            )
          )

          await expect(
            backend(token).redirect('/v1/file')
          ).rejects.toMatchObject({
            output: { statusCode: status },
            code: 'external_fetch_failed',
            event: {
              action: 'external_redirect',
              reason: `backend_responded_${status}`
            }
          })
        }
      )

      it.for([200, 302])(
        'should reject as a bad gateway a %s that names no location',
        async (status, { msw }) => {
          msw.use(
            http.get(
              `${backendUrl}/v1/file`,
              () => new HttpResponse(null, { status })
            )
          )

          await expect(
            backend(token).redirect('/v1/file')
          ).rejects.toMatchObject({
            output: { statusCode: 502 },
            code: 'external_redirect_invalid',
            event: {
              action: 'external_redirect',
              reason: 'missing_location_header'
            }
          })
        }
      )
    })

    describe('stream', () => {
      /**
       * @param {Readable} body
       */
      const read = async (body) =>
        Buffer.concat(await body.toArray()).toString()

      it('should resolve to the body as a node stream with the type and name the backend gave it', async ({
        msw
      }) => {
        msw.use(
          http.get(
            `${backendUrl}/v1/export.csv`,
            () =>
              new HttpResponse('a,b\n1,2\n', {
                headers: {
                  'content-type': 'text/csv',
                  'content-disposition': 'attachment; filename="export.csv"'
                }
              })
          )
        )

        const { body, contentType, contentDisposition } =
          await backend(token).stream('/v1/export.csv')

        expect({
          body: await read(body),
          contentType,
          contentDisposition
        }).toStrictEqual({
          body: 'a,b\n1,2\n',
          contentType: 'text/csv',
          contentDisposition: 'attachment; filename="export.csv"'
        })
      })

      it('should resolve to nulls where the backend named no type or name', async ({
        msw
      }) => {
        msw.use(
          http.get(
            `${backendUrl}/v1/export.csv`,
            () => new HttpResponse(new Blob(['a']))
          )
        )

        const { contentType, contentDisposition } =
          await backend(token).stream('/v1/export.csv')

        expect({ contentType, contentDisposition }).toStrictEqual({
          contentType: null,
          contentDisposition: null
        })
      })

      it('should reject as a bad gateway an answer with no body', async ({
        msw
      }) => {
        msw.use(
          http.get(
            `${backendUrl}/v1/export.csv`,
            () => new HttpResponse(null, { status: 204 })
          )
        )

        await expect(
          backend(token).stream('/v1/export.csv')
        ).rejects.toMatchObject({
          output: { statusCode: 502 },
          code: 'external_fetch_failed',
          event: { action: 'external_fetch', reason: 'missing_body' }
        })
      })

      it.for([302, 304])(
        'should reject as a bad gateway a %s',
        async (status, { msw }) => {
          msw.use(
            http.get(
              `${backendUrl}/v1/export.csv`,
              () => new HttpResponse(null, { status })
            )
          )

          await expect(
            backend(token).stream('/v1/export.csv')
          ).rejects.toMatchObject({
            output: { statusCode: 502 },
            code: 'external_fetch_failed',
            event: {
              action: 'external_fetch',
              reason: `backend_responded_${status}`
            }
          })
        }
      )

      it('should not ask for json', async ({ msw }) => {
        /** @type {(string | null)[]} */
        const accepted = []
        msw.use(
          http.get(`${backendUrl}/v1/export.csv`, ({ request }) => {
            accepted.push(request.headers.get('accept'))
            return new HttpResponse('a')
          })
        )

        await backend(token).stream('/v1/export.csv')

        expect(accepted).not.toContain('application/json')
      })

      it.for([404, 403])(
        'should reject a %s as that status rather than a gateway fault',
        async (status, { msw }) => {
          msw.use(
            http.get(
              `${backendUrl}/v1/export.csv`,
              () => new HttpResponse(null, { status })
            )
          )

          await expect(
            backend(token).stream('/v1/export.csv')
          ).rejects.toMatchObject({
            output: { statusCode: status },
            code: 'external_fetch_failed',
            event: {
              action: 'external_fetch',
              reason: `backend_responded_${status}`
            }
          })
        }
      )
    })

    it.for(/** @type {const} */ (['redirect', 'stream']))(
      'should %s through the client onError',
      async (method, { msw }) => {
        class Mapped extends Error {}
        msw.use(
          http.get(
            `${backendUrl}/v1/file`,
            () => new HttpResponse(null, { status: 404 })
          )
        )

        await expect(
          backend(token, {
            onError: () => {
              throw new Mapped()
            }
          })[method]('/v1/file')
        ).rejects.toBeInstanceOf(Mapped)
      }
    )

    it.for(/** @type {const} */ (['redirect', 'stream']))(
      'should %s with the query',
      async (method, { msw }) => {
        /** @type {string[]} */
        const searches = []
        msw.use(
          http.get(`${backendUrl}/v1/file`, ({ request }) => {
            searches.push(new URL(request.url).search)
            return new HttpResponse('bytes', {
              headers: { location: 'https://storage.test/file' }
            })
          })
        )

        await backend(token)[method]('/v1/file', {
          query: { unredacted: 'true', year: undefined }
        })

        expect(searches).toStrictEqual(['?unredacted=true'])
      }
    )

    it.for(/** @type {const} */ (['redirect', 'stream']))(
      'should %s carrying the token and the trace id',
      async (method, { msw }) => {
        /** @type {{ authorization: string | null, traceId: string | null }[]} */
        const requests = []
        msw.use(
          http.get(`${backendUrl}/v1/file`, ({ request }) => {
            requests.push({
              authorization: request.headers.get('authorization'),
              traceId: request.headers.get('x-cdp-request-id')
            })
            return new HttpResponse('bytes', {
              headers: { location: 'https://storage.test/file' }
            })
          })
        )

        await backend(token)[method]('/v1/file')

        expect(requests).toStrictEqual([
          { authorization: 'Bearer a-token', traceId: 'mock-trace-id-1' }
        ])
      }
    )
  })

  describe(strictly, () => {
    /** @type {Joi.ObjectSchema<{ id: string, count: number }>} */
    const thingSchema = Joi.object({
      id: Joi.string().required(),
      count: Joi.number().required()
    })

    it('should resolve to the validated value, typed by the schema', async ({
      msw
    }) => {
      msw.use(
        http.get(`${backendUrl}/v1/thing`, () =>
          HttpResponse.json({ id: 'thing-1', count: 2 })
        )
      )

      const fetchThing = () =>
        backend(token).get('/v1/thing', { parse: strictly(thingSchema) })

      await expect(fetchThing()).resolves.toStrictEqual({
        id: 'thing-1',
        count: 2
      })
      expectTypeOf(fetchThing).returns.resolves.toEqualTypeOf({
        id: '',
        count: 0
      })
    })

    it('should reject as a bad gateway naming the url and every failing field', async ({
      msw
    }) => {
      msw.use(
        http.get(`${backendUrl}/v1/thing`, () => HttpResponse.json({ id: 1 }))
      )

      await expect(
        backend(token).get('/v1/thing', { parse: strictly(thingSchema) })
      ).rejects.toMatchObject({
        isBoom: true,
        output: { statusCode: 502 },
        code: 'backend_response_invalid',
        message: 'Invalid response from url: http://epr-backend.test/v1/thing',
        event: {
          action: 'parse_backend_response',
          reason: 'id: string.base; count: any.required'
        }
      })
    })

    it('should keep the values the backend sent out of the reason', async ({
      msw
    }) => {
      msw.use(
        http.get(`${backendUrl}/v1/thing`, () =>
          HttpResponse.json({ id: 'jane@example.com', count: 2 })
        )
      )

      await expect(
        backend(token).get('/v1/thing', {
          parse: strictly(
            thingSchema.keys({ id: Joi.string().pattern(/^thing-/) })
          )
        })
      ).rejects.toMatchObject({
        event: { reason: 'id: string.pattern.base' }
      })
    })

    it('should reject as a bad gateway when the backend sends no body', async ({
      msw
    }) => {
      msw.use(
        http.get(
          `${backendUrl}/v1/thing`,
          () => new HttpResponse(null, { status: 204 })
        )
      )

      await expect(
        backend(token).get('/v1/thing', { parse: strictly(thingSchema) })
      ).rejects.toMatchObject({
        output: { statusCode: 502 },
        code: 'backend_response_invalid',
        event: { reason: 'response: any.required' }
      })
    })
  })
})
