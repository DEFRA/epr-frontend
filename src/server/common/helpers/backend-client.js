import { Readable } from 'node:stream'

import Boom from '@hapi/boom'
import { withTraceId } from '@defra/hapi-tracing'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import {
  badGateway,
  classifierTail,
  internal,
  upstreamStatus
} from './logging/cdp-boom.js'
import { getTracingHeaderName } from './request-tracing.js'

/**
 * @import { ReadableStream as WebReadableStream } from 'node:stream/web'
 * @import { Schema } from 'joi'
 * @import { BackendToken } from './backend-token.js'
 */

/**
 * @typedef {{
 *   body: Readable,
 *   contentDisposition: string | null,
 *   contentType: string | null
 * }} BackendStream
 */

/**
 * @typedef {(error: unknown) => never} OnError
 */

/**
 * @template T
 * @typedef {(payload: unknown, context: { url: string }) => T} Parse
 */

/**
 * @typedef {Record<string, string | number | undefined>} Query
 */

/**
 * `timeout` is in milliseconds.
 * @template T
 * @typedef {{
 *   accept?: string,
 *   contentType?: string,
 *   ifMatch?: string,
 *   onError?: OnError,
 *   parse?: Parse<T>,
 *   query?: Query,
 *   timeout?: number
 * }} CallOptions
 */

export const MEDIA_TYPES = Object.freeze({
  json: 'application/json',
  jsonApi: 'application/vnd.api+json'
})

/**
 * Validates the response against `schema`, failing as a bad gateway that names
 * every field the backend got wrong, and how, but never the values it sent. A
 * response with no body fails too.
 * @template T
 * @param {Schema<T>} schema
 * @returns {Parse<T>}
 */
export const strictly =
  (schema) =>
  (payload, { url }) => {
    const { error, value } = schema
      .required()
      .validate(payload, { abortEarly: false })

    if (error) {
      throw badGateway(
        `Invalid response from url: ${url}`,
        errorCodes.backendResponseInvalid,
        {
          event: {
            action: 'parse_backend_response',
            reason: error.details
              .map(
                (detail) =>
                  `${detail.path.join('.') || 'response'}: ${detail.type}`
              )
              .join('; ')
          }
        }
      )
    }

    return value
  }

/**
 * JSON, or a media type built on it, such as JSON:API's.
 * @param {Response} response
 */
const hasJsonBody = (response) =>
  /^application\/([\w.-]+\+)?json\b/i.test(
    response.headers.get('content-type') ?? ''
  )

/**
 * @param {string} url
 * @param {Error} cause
 */
const fetchFailed = (url, cause) =>
  internal(`Failed to fetch from url: ${url}`, errorCodes.externalFetchFailed, {
    event: { action: 'external_fetch', reason: classifierTail(cause) },
    cause
  })

/**
 * @param {string} url
 * @param {RequestInit & { headers: Record<string, string> }} init
 */
const request = async (url, init) => {
  try {
    return await fetch(url, {
      ...init,
      headers: withTraceId(getTracingHeaderName(), init.headers)
    })
  } catch (error) {
    throw fetchFailed(url, error)
  }
}

/**
 * @param {string} url
 * @param {Response} response
 * @returns {Promise<unknown>}
 */
const readJson = async (url, response) => {
  try {
    return await response.json()
  } catch (error) {
    throw fetchFailed(url, error)
  }
}

/**
 * Only a 4xx or 5xx is the backend refusing; any other answer that is not ok
 * leaves the caller nothing to use.
 * @param {Response} response
 */
const isRefusal = (response) => response.status >= statusCodes.badRequest

/**
 * @param {string} url
 * @param {Response} response
 * @param {string} action
 */
const unexpectedStatus = (url, response, action) =>
  badGateway(
    `Backend answered ${response.status} for: ${url}`,
    errorCodes.externalFetchFailed,
    { event: { action, reason: `backend_responded_${response.status}` } }
  )

/**
 * A refusal keeps its own status, so it reaches the caller as itself rather
 * than as a gateway fault.
 * @param {string} url
 * @param {Response} response
 * @param {string} action
 */
const refusal = (url, response, action) =>
  upstreamStatus(
    `Backend refused: ${url}`,
    response.status,
    errorCodes.externalFetchFailed,
    { event: { action, reason: `backend_responded_${response.status}` } }
  )

/**
 * @param {string} url
 * @param {Response} response
 */
const rejection = async (url, response) => {
  const error = Boom.boomify(
    new Error(
      `Failed to fetch from url: ${url}: ${response.status} ${response.statusText}`
    ),
    { statusCode: response.status }
  )

  if (hasJsonBody(response)) {
    error.output.payload = /** @type {Boom.Payload} */ (
      await readJson(url, response)
    )
  }

  return error
}

/**
 * @typedef {{
 *   accept: string,
 *   contentType?: string,
 *   ifMatch?: string,
 *   timeout?: number
 * }} SendOptions
 */

/**
 * The backend's answer once it has accepted the call.
 * @param {BackendToken} token
 * @param {string} method
 * @param {string} url
 * @param {unknown} body
 * @param {SendOptions} options
 * @returns {Promise<Response>}
 */
const send = async (
  token,
  method,
  url,
  body,
  { accept, contentType = MEDIA_TYPES.json, ifMatch, timeout }
) => {
  const hasBody = body !== undefined

  const response = await request(url, {
    method,
    headers: {
      Accept: accept,
      Authorization: `Bearer ${token}`,
      ...(hasBody && { 'Content-Type': contentType }),
      ...(ifMatch !== undefined && { 'If-Match': ifMatch })
    },
    body: hasBody ? JSON.stringify(body) : undefined,
    ...(timeout !== undefined && { signal: AbortSignal.timeout(timeout) })
  })

  if (isRefusal(response)) {
    throw await rejection(url, response)
  }

  if (!response.ok) {
    throw unexpectedStatus(url, response, 'external_fetch')
  }

  return response
}

/**
 * @param {string} url
 * @param {Response} response
 * @returns {Promise<unknown>}
 */
const bodyOf = (url, response) =>
  hasJsonBody(response) ? readJson(url, response) : Promise.resolve(undefined)

/**
 * @param {BackendToken} token
 * @param {string} method
 * @param {string} url
 * @param {unknown} body
 * @param {SendOptions} options
 * @returns {Promise<unknown>}
 */
const sendJson = async (token, method, url, body, options) =>
  bodyOf(url, await send(token, method, url, body, options))

/**
 * The version the backend tags its answer with, which a write based on it
 * sends back unchanged in `If-Match`.
 * @param {string} url
 * @param {Response} response
 * @returns {string}
 */
const versionOf = (url, response) => {
  const version = response.headers.get('etag')

  if (!version) {
    throw badGateway(
      `Backend gave no version for: ${url}`,
      errorCodes.externalFetchFailed,
      { event: { action: 'external_fetch', reason: 'missing_etag' } }
    )
  }

  return version
}

/**
 * @param {BackendToken} token
 * @param {string} url
 * @returns {Promise<string>}
 */
const sendForRedirect = async (token, url) => {
  const response = await request(url, {
    method: 'GET',
    redirect: 'manual',
    headers: { Authorization: `Bearer ${token}` }
  })
  const location = response.headers.get('location')

  if (!location && isRefusal(response)) {
    throw refusal(url, response, 'external_redirect')
  }

  if (!location) {
    throw badGateway(
      `Backend did not return a redirect for: ${url}`,
      errorCodes.externalRedirectInvalid,
      {
        event: {
          action: 'external_redirect',
          reason: 'missing_location_header'
        }
      }
    )
  }

  return location
}

/**
 * Hapi serialises a web stream as `{}`, so the body is handed over as a Node
 * stream. The double cast bridges a `@types/node` mismatch between the web
 * `ReadableStream` fetch answers with and the one `Readable.fromWeb` takes.
 * @param {BackendToken} token
 * @param {string} url
 * @returns {Promise<BackendStream>}
 */
const sendForStream = async (token, url) => {
  const response = await request(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` }
  })

  if (isRefusal(response)) {
    throw refusal(url, response, 'external_fetch')
  }

  if (!response.ok) {
    throw unexpectedStatus(url, response, 'external_fetch')
  }

  if (!response.body) {
    throw badGateway(
      `Backend answered with no body for: ${url}`,
      errorCodes.externalFetchFailed,
      { event: { action: 'external_fetch', reason: 'missing_body' } }
    )
  }

  return {
    body: Readable.fromWeb(
      /** @type {WebReadableStream} */ (/** @type {unknown} */ (response.body))
    ),
    contentDisposition: response.headers.get('content-disposition'),
    contentType: response.headers.get('content-type')
  }
}

/**
 * Calls the backend as `token`. A call's `onError` wins over the client's.
 * @param {BackendToken} token
 * @param {{ onError?: OnError }} [defaults]
 */
export const backend = (token, defaults = {}) => {
  /**
   * @param {string} endpoint
   * @param {Query} [query]
   */
  const urlOf = (endpoint, query = {}) => {
    const url = new URL(endpoint, config.get('eprBackendUrl'))

    Object.entries(query)
      .filter(([, value]) => value !== undefined)
      .forEach(([key, value]) => url.searchParams.append(key, String(value)))

    return url.href
  }

  /**
   * @template T
   * @param {{ onError?: OnError }} options
   * @param {() => Promise<T>} run
   * @returns {Promise<T>}
   */
  const guarded = async (options, run) => {
    const { onError } = { ...defaults, ...options }

    try {
      return await run()
    } catch (error) {
      onError?.(error)
      throw error
    }
  }

  /**
   * @template T
   * @param {string} method
   * @param {string} endpoint
   * @param {unknown} body
   * @param {CallOptions<T>} options
   * @returns {Promise<T>}
   */
  const call = (
    method,
    endpoint,
    body,
    {
      accept = MEDIA_TYPES.json,
      contentType,
      ifMatch,
      parse,
      query,
      timeout,
      ...options
    }
  ) =>
    guarded(options, async () => {
      const url = urlOf(endpoint, query)
      const payload = await sendJson(token, method, url, body, {
        accept,
        contentType,
        ifMatch,
        timeout
      })
      return parse ? parse(payload, { url }) : /** @type {T} */ (payload)
    })

  /**
   * @param {string} method
   */
  const withBody =
    (method) =>
    /**
     * @template [T=void]
     * @param {string} endpoint
     * @param {unknown} [body]
     * @param {CallOptions<T>} [options]
     * @returns {Promise<T>}
     */
    (endpoint, body, options = {}) =>
      call(method, endpoint, body, options)

  return {
    /**
     * @template [T=unknown]
     * @param {string} endpoint
     * @param {CallOptions<T>} [options]
     * @returns {Promise<T>}
     */
    get: (endpoint, options = {}) => call('GET', endpoint, undefined, options),
    /**
     * The body with the version the backend tags it with, for a write based
     * on it to send back in `If-Match`.
     * @template [T=unknown]
     * @param {string} endpoint
     * @param {CallOptions<T>} [options]
     * @returns {Promise<{ body: T, version: string }>}
     */
    getWithVersion: (
      endpoint,
      { accept = MEDIA_TYPES.json, parse, query, timeout, ...options } = {}
    ) =>
      guarded(options, async () => {
        const url = urlOf(endpoint, query)
        const response = await send(token, 'GET', url, undefined, {
          accept,
          timeout
        })
        const version = versionOf(url, response)
        const payload = await bodyOf(url, response)
        return {
          body: parse ? parse(payload, { url }) : /** @type {T} */ (payload),
          version
        }
      }),
    post: withBody('POST'),
    put: withBody('PUT'),
    patch: withBody('PATCH'),
    /**
     * @template [T=void]
     * @param {string} endpoint
     * @param {CallOptions<T>} [options]
     * @returns {Promise<T>}
     */
    delete: (endpoint, options = {}) =>
      call('DELETE', endpoint, undefined, options),
    /**
     * Where the backend redirects to, without following it.
     * @param {string} endpoint
     * @param {{ onError?: OnError, query?: Query }} [options]
     */
    redirect: (endpoint, { query, ...options } = {}) =>
      guarded(options, () => sendForRedirect(token, urlOf(endpoint, query))),
    /**
     * The body as a stream, for passing straight to `h.response`.
     * @param {string} endpoint
     * @param {{ onError?: OnError, query?: Query }} [options]
     */
    stream: (endpoint, { query, ...options } = {}) =>
      guarded(options, () => sendForStream(token, urlOf(endpoint, query)))
  }
}
