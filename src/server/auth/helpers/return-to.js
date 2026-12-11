import { config } from '#config/config.js'
import { isRegulatorBrowser } from './sign-in-provider.js'

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServer } from '#server/common/hapi-types.js'
 */

/**
 * The page a regulator asked for when their session had lapsed. `SameSite=None`,
 * as Entra ID posts the sign in code back cross-site.
 */
export const RETURN_TO_COOKIE = 'entra-id-return-to'

const ONE_HOUR_IN_MILLISECONDS = 3600000

/** @param {HapiServer} server */
export const registerReturnToCookie = (server) => {
  server.state(RETURN_TO_COOKIE, {
    password: config.get('session.cookie.password'),
    encoding: 'iron',
    path: '/',
    isSecure: true,
    isHttpOnly: true,
    isSameSite: 'None',
    ttl: ONE_HOUR_IN_MILLISECONDS,
    ignoreErrors: true,
    clearInvalid: true
  })
}

/**
 * @param {HapiRequest} request
 */
const isPageNavigation = (request) =>
  String(request.headers.accept ?? '').includes('text/html')

/**
 * Remembers the page a regulator asked for. Only a page can be returned to, so
 * a form submission or a background request is not remembered.
 * @param {HapiRequest} request
 * @param {ResponseObject} response
 */
export const rememberReturnTo = (request, response) => {
  if (
    isRegulatorBrowser(request) &&
    request.method === 'get' &&
    isPageNavigation(request)
  ) {
    response.state(
      RETURN_TO_COOKIE,
      `${request.localiseUrl(request.path)}${request.url.search}`
    )
  }
}

/**
 * Drops the remembered page, so the next sign in on this browser does not
 * inherit it.
 * @param {ResponseToolkit} h
 */
export const forgetReturnTo = (h) => {
  h.unstate(RETURN_TO_COOKIE)
}

/**
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @returns {string | undefined}
 */
export const takeReturnTo = (request, h) => {
  forgetReturnTo(h)

  // Sealed with iron, so only `rememberReturnTo` can have written it
  return /** @type {string | undefined} */ (request.state[RETURN_TO_COOKIE])
}
