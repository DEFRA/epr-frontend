import { config } from '#config/config.js'
import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import { MEDIA_TYPES } from '#server/common/helpers/backend-client.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { test } from '#vite/fixtures/server.js'

import {
  assertActivityWindowOpen,
  findActivityWindow,
  isBackendRefusalWithCode,
  openWhileActivityWindowOpen
} from './activity-window.js'

const path = '/organisations/500001/registrations/R26ER5001180114PL/things/2026'
const windowUrl = `${config.get('eprBackendUrl')}${path}`
const address = { path, type: 'thingWindows' }
const backendToken = toBackendToken('mock-token')
const event = { action: 'start_thing', reason: 'year=2026' }

/**
 * @param {Record<string, unknown>} attributes
 * @param {string} [type]
 */
const windowDocument = (attributes, type = 'thingWindows') =>
  HttpResponse.json(
    { data: { type, id: '500001/R26ER5001180114PL/2026', attributes } },
    { headers: { 'content-type': MEDIA_TYPES.jsonApi } }
  )

const open = { status: 'open', period: { to: '2027-02-27' } }
const closed = {
  status: 'closed',
  reason: 'deadlinePassed',
  period: { to: '2027-02-27' }
}

describe(findActivityWindow, () => {
  test('finds an open window, asking for JSON:API', async ({ msw }) => {
    /** @type {(string | null)[]} */
    const accepts = []
    msw.use(
      http.get(windowUrl, ({ request }) => {
        accepts.push(request.headers.get('accept'))
        return windowDocument(open)
      })
    )

    await expect(
      findActivityWindow(address, backendToken)
    ).resolves.toStrictEqual(open)
    expect(accepts).toStrictEqual([MEDIA_TYPES.jsonApi])
  })

  test('finds a closed window with its reason', async ({ msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(closed)))

    await expect(
      findActivityWindow(address, backendToken)
    ).resolves.toStrictEqual(closed)
  })

  test('finds no window where the backend has none', async ({ msw }) => {
    msw.use(
      http.get(
        windowUrl,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    await expect(findActivityWindow(address, backendToken)).resolves.toBeNull()
  })

  test('fails on a backend fault', async ({ msw }) => {
    msw.use(
      http.get(
        windowUrl,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    await expect(
      findActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.internalServerError }
    })
  })

  test.for(
    /** @type {[string, Record<string, unknown>][]} */ ([
      ['a closed window with no reason', { ...open, status: 'closed' }],
      ['an open window with a reason', { ...open, reason: 'deadlinePassed' }],
      ['a window with an unknown status', { ...open, status: 'upcoming' }],
      [
        'a last day that is not a date',
        { ...open, period: { to: '27/02/2027' } }
      ],
      [
        'a last day that is not a real day',
        { ...open, period: { to: '2027-02-31' } }
      ]
    ])
  )('fails on %s', async ([, attributes], { msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(attributes)))

    await expect(
      findActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
  })

  test('fails on another kind of window', async ({ msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(open, 'otherWindows')))

    await expect(
      findActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
  })
})

describe(assertActivityWindowOpen, () => {
  test('lets an open window through', async ({ msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(open)))

    await expect(
      assertActivityWindowOpen({ address, event }, backendToken)
    ).resolves.toBeUndefined()
  })

  test('answers 404 naming the window closed once it has closed', async ({
    msw
  }) => {
    msw.use(http.get(windowUrl, () => windowDocument(closed)))

    await expect(
      assertActivityWindowOpen({ address, event }, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.notFound },
      code: errorCodes.activityWindowClosed,
      event
    })
  })

  test('answers 404 naming the window not found where the backend has none', async ({
    msw
  }) => {
    msw.use(
      http.get(
        windowUrl,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    await expect(
      assertActivityWindowOpen({ address, event }, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.notFound },
      code: errorCodes.activityWindowNotFound
    })
  })
})

describe(openWhileActivityWindowOpen, () => {
  test("keeps the route's own options and gates after its own steps", () => {
    const ownStep = { method: () => 'own', assign: 'own' }

    const gated = openWhileActivityWindowOpen(
      { options: { pre: [ownStep], tags: ['thing'] } },
      () => ({ address, event })
    )

    expect(gated.options.tags).toStrictEqual(['thing'])
    expect(gated.options.pre).toHaveLength(2)
    expect(gated.options.pre[0]).toBe(ownStep)
  })
})

describe(isBackendRefusalWithCode, () => {
  const code = 'thing-closed'

  test.each([
    ['matches the refusal with that code', { errors: [{ code }] }, true],
    ['does not match another code', { errors: [{ code: 'other' }] }, false],
    ['does not match a refusal with no errors', { message: 'Conflict' }, false],
    ['does not match a refusal with no body', undefined, false]
  ])('%s', (_, payload, expected) => {
    expect(isBackendRefusalWithCode({ output: { payload } }, code)).toBe(
      expected
    )
  })
})
