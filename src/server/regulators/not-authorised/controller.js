import { SELECT_ACCOUNT_QUERY } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { paths } from '#server/paths.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 */

/**
 * Where the Entra ID form post sends a regulator whose account holds no role
 * on this service. The redirect is still a cross-site navigation: it carries
 * the `Lax` cookie consent cookie but not the `Strict` session or crumb
 * cookies. The cookie banner works because this route issues a fresh crumb,
 * not because the crumb cookie arrives.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const controller = {
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: (request, h) =>
    h
      .view('regulators/not-authorised/index', {
        pageTitle: request.t('regulators:notAuthorised:pageTitle'),
        signInUrl: `${request.localiseUrl(paths.auth.entraId.login)}?${SELECT_ACCOUNT_QUERY}`
      })
      .code(statusCodes.forbidden)
}

export { controller }
