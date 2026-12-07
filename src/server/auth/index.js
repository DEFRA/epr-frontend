import { config } from '#config/config.js'
import {
  defraIdCallbackController,
  entraIdCallbackController,
  entraIdFormPostCallbackController
} from '#server/auth/callback/controller.js'
import { controller as organisationController } from '#server/auth/organisation/controller.js'
import {
  registerSignInProviderCookie,
  redirectToSignedOut
} from '#server/auth/helpers/sign-in-provider.js'
import { paths } from '#server/paths.js'

/**
 * Auth plugin
 * Registers auth routes for OAuth2/OIDC callback, organisation selection, and logout callback
 *
 * When the entraId feature flag is enabled, also registers the Entra ID
 * OAuth2/OIDC callback route used by regulator sign in.
 */
const auth = {
  plugin: {
    name: 'auth',
    register: (server) => {
      registerSignInProviderCookie(server)

      server.route([
        {
          ...defraIdCallbackController,
          method: 'GET',
          path: paths.auth.defraId.callback
        },
        {
          handler: redirectToSignedOut,
          method: 'GET',
          options: { auth: false },
          path: paths.auth.postLogoutRedirect
        },
        {
          ...organisationController,
          method: 'GET',
          path: paths.auth.defraId.organisation
        }
      ])

      if (config.get('featureFlags.regulatorAccess')) {
        // Both stay registered, so a sign in already under way finishes
        // whichever way `featureFlags.entraFormPost` is switched
        server.route([
          {
            ...entraIdCallbackController,
            method: 'GET',
            path: paths.auth.entraId.callback
          },
          {
            ...entraIdFormPostCallbackController,
            method: 'POST',
            path: paths.auth.entraId.callback
          }
        ])
      }
    }
  }
}

export { auth }
