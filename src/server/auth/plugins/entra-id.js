import { asHapiRequest } from '#server/common/hapi-types.js'
import { config } from '#config/config.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { paths } from '#server/paths.js'
import { createOidcConfig, postLogin, preLogin } from '@defra/hapi-auth-oidc'
import bell from '@hapi/bell'
import * as jose from 'jose'
import { allowInsecureRequests } from 'openid-client' // NOSONAR: javascript:S1874 - see registerFormPostSignIn
import { getTokenExpiresAt } from '../helpers/build-session.js'
import { getRedirectUrl } from '../helpers/get-redirect-url.js'
import { recordSignInReferrer } from '../helpers/record-sign-in-referrer.js'

/**
 * @import { AzureB2CTokenParams, BellProfileTarget, OAuthTokenParams } from '../types/auth.js'
 * @import { Request, ResponseObject, ResponseToolkit, Server, ServerRegisterPluginObject } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { AuthProvider } from '../types/auth-provider.js'
 * @import { UserSession } from '../types/session.js'
 * @import { OidcConfig } from '../helpers/get-oidc-configuration.js'
 * @import { Configuration } from 'openid-client'
 */

export const OIDC_ENTRA_ID = 'entra-id'

const CLIENT_ID_KEY = 'entraId.clientId'
const CLIENT_SECRET_KEY = 'entraId.clientSecret'

/**
 * Marks a sign in that asks Entra ID which account to use. Entra ID returns
 * whoever is already signed in unless the authorize request asks otherwise, so
 * an account this service has refused signs straight back in and meets the
 * same refusal. Asking on every sign in would put an account picker in front
 * of the regulators who hold one account.
 */
export const SELECT_ACCOUNT_QUERY = 'selectAccount'

/**
 * The app asks for `api://{clientId}/.default` as a resource scope for its own
 * app registration, so Entra issues an access token — rather than the id
 * token — carrying the `roles` app-role assignment claim. Sign-in and refresh
 * ask for the same scopes, so a refreshed session keeps that claim.
 * @param {string} clientId
 * @returns {string[]}
 */
const entraIdScopes = (clientId) => [
  'openid',
  'profile',
  'email',
  'offline_access',
  `api://${clientId}/.default`
]

/**
 * Subset of the Entra ID access token payload claims the app reads. Mirrors
 * the `DefraIdJwtPayload` typedef pattern in `../types/auth.js`.
 *
 * The token's `roles` claim is absent here on purpose. It is what the backend
 * resolves a regulator from, and the backend holds that mapping alone.
 *
 * Authoritative claim list: Microsoft's access token reference for v2.0
 * tokens https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens
 * @typedef {{
 *   oid: string
 *   preferred_username: string
 *   exp: number
 * }} EntraIdJwtPayload
 */

/**
 * Describe what Entra ID does differently from the other OIDC providers.
 *
 * An Entra ID session presents the access token to the backend, so the access
 * token is both the token to verify and the token the session carries. The id
 * token stays for the `id_token_hint` on logout.
 * @param {OidcConfig} oidcConf - Entra ID OIDC discovery document
 * @returns {AuthProvider}
 */
const createEntraIdAuthProvider = (oidcConf) => {
  // `jose` treats an absent `issuer` as "do not check the issuer", so a
  // discovery document without one would verify a token from anybody.
  if (!oidcConf.issuer) {
    throw new Error('Entra ID discovery document names no issuer')
  }

  const clientId = config.get(CLIENT_ID_KEY)

  const JWKS = jose.createRemoteJWKSet(new URL(oidcConf.jwks_uri))

  /**
   * Verifies the OAuth2 access token, not the id token.
   * @param {string} token
   * @returns {Promise<EntraIdJwtPayload>}
   */
  const verifyToken = async (token) => {
    const { payload } = await jose.jwtVerify(token, JWKS, {
      algorithms: ['RS256'],
      audience: clientId,
      issuer: oidcConf.issuer
    })

    return /** @type {EntraIdJwtPayload} */ (payload)
  }

  return {
    tokenRequestParams: {
      client_id: clientId,
      client_secret: config.get(CLIENT_SECRET_KEY),
      scope: entraIdScopes(clientId).join(' ')
    },
    selectBackendToken: (tokens) => {
      if (!tokens.access_token) {
        throw new Error('Entra ID returned no access token')
      }

      return toBackendToken(tokens.access_token)
    },
    verifyBackendToken: async (token) => {
      const payload = await verifyToken(token)

      return {
        profile: { id: payload.oid, email: payload.preferred_username },
        expiresAt: getTokenExpiresAt(payload)
      }
    }
  }
}

/**
 * Holds the PKCE verifier, state and nonce between leaving for Entra ID and
 * coming back. Entra ID posts the code back cross-site, and a browser sends a
 * cookie on a cross-site post only when it is `SameSite=None`, which in turn
 * must be `Secure`.
 */
export const ENTRA_ID_SIGN_IN_COOKIE = 'entra-id-sign-in'

/**
 * Starts and completes an Entra ID sign in.
 *
 * Entra ID posts the code back in a form rather than the callback address,
 * because its codes can outgrow the query string the CDP firewall allows.
 * @typedef {{
 *   signIn: (request: HapiRequest, h: ResponseToolkit) => Promise<ResponseObject>
 *   completeSignIn: (request: HapiRequest, h: ResponseToolkit) => Promise<UserSession>
 * }} EntraIdSignIn
 */

/**
 * @param {Configuration} oidcConfig - The OIDC client for Entra ID
 * @param {string} clientId
 * @returns {EntraIdSignIn['signIn']}
 */
const createSignIn = (oidcConfig, clientId) => async (request, h) => {
  const redirect = await preLogin({
    oidcConfig,
    opts: {
      cookie: ENTRA_ID_SIGN_IN_COOKIE,
      oidc: {
        externalBaseUrl: getRedirectUrl(request, '/'),
        loginCallbackUri: paths.auth.entraId.callback,
        scope: entraIdScopes(clientId).join(' '),
        responseMode: 'form_post'
      }
    },
    h,
    logger: request.logger
  })

  if (Object.hasOwn(request.query, SELECT_ACCOUNT_QUERY)) {
    const authorizeUrl = new URL(redirect.headers.location)
    authorizeUrl.searchParams.set('prompt', 'select_account')
    redirect.location(authorizeUrl.href)
  }

  return redirect
}

/**
 * @param {Configuration} oidcConfig - The OIDC client for Entra ID
 * @param {OidcConfig} oidcConf - Entra ID OIDC discovery document
 * @param {AuthProvider} authProvider - What Entra ID does differently
 * @returns {EntraIdSignIn['completeSignIn']}
 */
const createCompleteSignIn =
  (oidcConfig, oidcConf, authProvider) => async (request, h) => {
    /** @type {{ codeVerifier?: string, nonce?: string, state?: string }} */
    const { codeVerifier, nonce, state } =
      request.state[ENTRA_ID_SIGN_IN_COOKIE] ?? {}
    h.unstate(ENTRA_ID_SIGN_IN_COOKIE)

    const currentUrl = new URL(
      getRedirectUrl(request, paths.auth.entraId.callback)
    )
    for (const [name, value] of Object.entries(request.payload)) {
      currentUrl.searchParams.set(name, String(value))
    }

    const tokens = await postLogin({
      codeVerifier,
      nonce,
      state,
      oidcConfig,
      currentUrl,
      logger: request.logger
    })

    const backendToken = authProvider.selectBackendToken({
      id_token: tokens.idToken,
      access_token: tokens.accessToken
    })
    const { profile, expiresAt } =
      await authProvider.verifyBackendToken(backendToken)

    return {
      provider: OIDC_ENTRA_ID,
      profile,
      expiresAt,
      idToken: tokens.idToken,
      backendToken,
      refreshToken: tokens.refreshToken,
      urls: {
        token: oidcConf.token_endpoint,
        logout: oidcConf.end_session_endpoint
      },
      role: null,
      scope: []
    }
  }

/**
 * The sign in that brings the code back in the callback address, which some
 * Entra ID codes outgrow. Stays until `featureFlags.entraFormPost` is on
 * everywhere.
 * @param {Server} server
 * @param {OidcConfig} oidcConf - Entra ID OIDC discovery document
 * @param {AuthProvider} authProvider - What Entra ID does differently
 */
const registerBellStrategy = async (server, oidcConf, authProvider) => {
  const clientId = config.get(CLIENT_ID_KEY)

  // `once: true` — bell may already be registered by the defra-id plugin;
  // hapi throws if the same plugin is registered twice without this.
  await server.register(bell, { once: true })

  server.auth.strategy(OIDC_ENTRA_ID, 'bell', {
    clientId,
    clientSecret: config.get(CLIENT_SECRET_KEY),
    cookie: 'bell-entra-id',
    isSecure: config.get('session.cookie.secure'),
    location: (request) => {
      recordSignInReferrer(request)

      return getRedirectUrl(asHapiRequest(request), paths.auth.entraId.callback)
    },
    password: config.get('session.cookie.password'),
    provider: {
      name: OIDC_ENTRA_ID,
      protocol: 'oauth2',
      useParamsAuth: true,
      auth: oidcConf.authorization_endpoint,
      token: oidcConf.token_endpoint,
      scope: entraIdScopes(clientId),
      /**
       * Mutates bell's credentials into a `UserSession`.
       * @param {BellProfileTarget} credentials
       * @param {OAuthTokenParams | AzureB2CTokenParams} params
       * @returns {Promise<void>}
       */
      profile: async function (credentials, params) {
        const backendToken = authProvider.selectBackendToken(params)
        const { profile, expiresAt } =
          await authProvider.verifyBackendToken(backendToken)

        credentials.profile = profile
        credentials.expiresAt = expiresAt
        credentials.idToken = params.id_token
        credentials.backendToken = backendToken
        credentials.urls = {
          token: oidcConf.token_endpoint,
          logout: oidcConf.end_session_endpoint
        }
        credentials.scope = []
      }
    },
    /** @param {Request} request */
    providerParams: (request) =>
      Object.hasOwn(request.query, SELECT_ACCOUNT_QUERY)
        ? { response_mode: 'query', prompt: 'select_account' }
        : { response_mode: 'query' }
  })
}

/**
 * @param {Server} server
 * @param {OidcConfig} oidcConf - Entra ID OIDC discovery document
 * @param {AuthProvider} authProvider - What Entra ID does differently
 */
const registerFormPostSignIn = async (server, oidcConf, authProvider) => {
  const discoveryUri = config.get('entraId.oidcWellKnownConfigurationUrl')
  const clientId = config.get(CLIENT_ID_KEY)

  const oidcConfig = await createOidcConfig({
    discoveryUri,
    clientId,
    authProvider: {
      type: 'client_secret',
      getCredentials: async () => config.get(CLIENT_SECRET_KEY)
    },
    // The Entra ID stub serves plain HTTP locally and in journey tests
    discoveryRequestOptions: discoveryUri.startsWith('http:')
      ? { execute: [allowInsecureRequests] } // NOSONAR: javascript:S1874 - deprecated to warn off production use; stub only
      : {}
  })

  server.state(ENTRA_ID_SIGN_IN_COOKIE, {
    password: config.get('session.cookie.password'),
    encoding: 'iron',
    path: '/',
    isSecure: true,
    isHttpOnly: true,
    isSameSite: 'None',
    ignoreErrors: true,
    clearInvalid: true
  })

  server.expose({
    signIn: createSignIn(oidcConfig, clientId),
    completeSignIn: createCompleteSignIn(oidcConfig, oidcConf, authProvider)
  })
}

/**
 * Create Entra ID OIDC authentication plugin. Registers both sign ins, so a
 * sign in already under way finishes whichever way `featureFlags.entraFormPost`
 * is switched.
 * @param {OidcConfig} oidcConf - Entra ID OIDC discovery document
 * @param {AuthProvider} authProvider - What Entra ID does differently
 * @returns {ServerRegisterPluginObject<void>}
 */
const createEntraId = (oidcConf, authProvider) => ({
  plugin: {
    name: OIDC_ENTRA_ID,
    register: async (server) => {
      await registerBellStrategy(server, oidcConf, authProvider)
      await registerFormPostSignIn(server, oidcConf, authProvider)
    }
  }
})

export { createEntraId, createEntraIdAuthProvider }
