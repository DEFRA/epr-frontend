import { SELECT_ACCOUNT_QUERY } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { paths } from '#server/paths.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 */

/**
 * The page a regulator whose account holds no role on this service sees.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 */
const notAuthorisedView = (request, h) =>
  h
    .view('regulators/not-authorised/index', {
      pageTitle: request.t('regulators:notAuthorised:pageTitle'),
      signInUrl: `${request.localiseUrl(paths.auth.entraId.login)}?${SELECT_ACCOUNT_QUERY}`
    })
    .code(statusCodes.forbidden)

/**
 * Where the Entra ID form post sends a refused regulator. The redirect is
 * still a cross-site navigation: it carries the `Lax` cookie consent cookie
 * but not the `Strict` session or crumb cookies. The cookie banner works
 * because this route issues a fresh crumb, not because the crumb cookie
 * arrives.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const controller = {
  handler: notAuthorisedView
}

export { controller, notAuthorisedView }
