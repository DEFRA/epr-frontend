/** @import { SetupServer } from 'msw/node'; */
import { config } from '#config/config.js'
import { getOidcConfiguration } from '#server/auth/helpers/get-oidc-configuration.js'
import {
  OIDC_ENTRA_ID,
  createEntraId,
  createEntraIdAuthProvider
} from '#server/auth/plugins/entra-id.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { asHapiRequest } from '#server/common/hapi-types.js'
import { paths } from '#server/paths.js'
import { ENTRA_ID_BASE_URL, beforeEach, it } from '#vite/fixtures/server.js'
import hapi from '@hapi/hapi'
import * as jose from 'jose'
import { http, HttpResponse } from 'msw'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { createRequire } from 'node:module'
import { afterEach, describe, expect } from 'vitest'

/**
 * @import { ProviderTokens } from '#server/auth/types/auth-provider.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 */

const oidcConf = {
  issuer: ENTRA_ID_BASE_URL,
  authorization_endpoint: `${ENTRA_ID_BASE_URL}/authorize`,
  token_endpoint: `${ENTRA_ID_BASE_URL}/token`,
  end_session_endpoint: `${ENTRA_ID_BASE_URL}/logout`,
  jwks_uri: `${ENTRA_ID_BASE_URL}/.well-known/jwks.json`
}

const { privateKey: privateKeyObject, publicKey: publicKeyObject } =
  generateKeyPairSync('rsa', { modulusLength: 2048 })

const publicKey = publicKeyObject.export({ format: 'jwk' })
const privateKeyPem = createPrivateKey(
  privateKeyObject.export({ type: 'pkcs8', format: 'pem' })
)

const expiresInAnHour = Math.floor(Date.now() / 1000) + 3600

/**
 * @param {Record<string, unknown>} payload
 * @returns {Promise<BackendToken>}
 */
const signAccessToken = (payload) =>
  new jose.SignJWT({ exp: expiresInAnHour, ...payload })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key-id' })
    .sign(privateKeyPem)
    .then(toBackendToken)

const entraClaims = {
  oid: 'entra-user-id',
  preferred_username: 'jane.doe@example.com',
  aud: 'test-entra-client-id',
  iss: oidcConf.issuer
}

/**
 * @param {ProviderTokens} tokens
 * @returns {ProviderTokens}
 */
const tokenResponse = (tokens) => tokens

describe(createEntraIdAuthProvider, () => {
  beforeEach(({ msw }) => {
    msw.use(
      http.get(oidcConf.jwks_uri, () =>
        HttpResponse.json({ keys: [{ ...publicKey, kid: 'test-key-id' }] })
      )
    )
  })

  describe('the parameters on a refresh request', () => {
    it('asks Entra ID with its own client credentials', () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      expect(authProvider.tokenRequestParams).toMatchObject({
        client_id: 'test-entra-client-id',
        client_secret: 'test-entra-secret'
      })
    })

    it('asks for the resource scope that carries the roles claim', () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      expect(authProvider.tokenRequestParams.scope).toBe(
        'openid profile email offline_access api://test-entra-client-id/.default'
      )
    })

    it('sends no serviceId, which belongs to Defra ID alone', () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      expect(authProvider.tokenRequestParams).not.toHaveProperty('serviceId')
    })
  })

  describe('the token presented to the backend', () => {
    it('is the access token, which carries the roles claim', () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      expect(
        authProvider.selectBackendToken(
          tokenResponse({
            id_token: 'an-id-token',
            access_token: 'an-access-token'
          })
        )
      ).toBe('an-access-token')
    })

    it('is refused when Entra ID returns no access token', () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      expect(() =>
        authProvider.selectBackendToken(
          tokenResponse({ id_token: 'an-id-token' })
        )
      ).toThrow('Entra ID returned no access token')
    })
  })

  describe('the identity read from a verified access token', () => {
    it('takes the profile from the Entra ID claims', async () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      const { profile } = await authProvider.verifyBackendToken(
        await signAccessToken(entraClaims)
      )

      expect(profile).toStrictEqual({
        id: 'entra-user-id',
        email: 'jane.doe@example.com'
      })
    })

    it('takes the expiry from the access token, not from the id token', async () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      const { expiresAt } = await authProvider.verifyBackendToken(
        await signAccessToken(entraClaims)
      )

      expect(expiresAt).toBe(new Date(expiresInAnHour * 1000).toISOString())
    })

    it('refuses a token issued for another audience', async () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      await expect(
        authProvider.verifyBackendToken(
          await signAccessToken({ ...entraClaims, aud: 'another-app' })
        )
      ).rejects.toThrow('unexpected "aud" claim value')
    })

    it('refuses a token issued by someone other than the provider the discovery document names', async () => {
      const authProvider = createEntraIdAuthProvider(oidcConf)

      await expect(
        authProvider.verifyBackendToken(
          await signAccessToken({
            ...entraClaims,
            iss: 'https://login.microsoftonline.com/another-tenant/v2.0'
          })
        )
      ).rejects.toThrow('unexpected "iss" claim value')
    })

    it('refuses a discovery document that names no issuer, rather than check no issuer at all', async ({
      msw
    }) => {
      const wellKnownUrl = `${ENTRA_ID_BASE_URL}/.well-known/openid-configuration`
      const { issuer: _issuer, ...withoutIssuer } = oidcConf
      msw.use(http.get(wellKnownUrl, () => HttpResponse.json(withoutIssuer)))

      await expect(
        getOidcConfiguration(wellKnownUrl).then(createEntraIdAuthProvider)
      ).rejects.toThrow('Entra ID discovery document names no issuer')
    })

    it('follows the discovery document to a different provider', async () => {
      const authProvider = createEntraIdAuthProvider({
        ...oidcConf,
        issuer: 'http://another-entra-id.auth'
      })

      const { profile } = await authProvider.verifyBackendToken(
        await signAccessToken({
          ...entraClaims,
          iss: 'http://another-entra-id.auth'
        })
      )

      expect(profile.id).toBe('entra-user-id')
    })
  })
})

describe(createEntraId, () => {
  const httpsEntraId = 'https://login.entra.example/tenant/v2.0'
  const discoveryUrl = `${httpsEntraId}/.well-known/openid-configuration`
  const fixtureDiscoveryUrl = config.get(
    'entraId.oidcWellKnownConfigurationUrl'
  )

  // Like Entra ID's own, this document does not advertise PKCE support, so a
  // sign in also sends a nonce and checks the id token carries it back.
  beforeEach(({ msw }) => {
    msw.use(
      http.get(discoveryUrl, () =>
        HttpResponse.json({
          issuer: httpsEntraId,
          authorization_endpoint: `${httpsEntraId}/authorize`,
          token_endpoint: `${httpsEntraId}/token`,
          jwks_uri: `${httpsEntraId}/keys`,
          response_types_supported: ['code']
        })
      ),
      http.get(oidcConf.jwks_uri, () =>
        HttpResponse.json({ keys: [{ ...publicKey, kid: 'test-key-id' }] })
      )
    )
    config.set('entraId.oidcWellKnownConfigurationUrl', discoveryUrl)
  })

  afterEach(() => {
    config.set('entraId.oidcWellKnownConfigurationUrl', fixtureDiscoveryUrl)
  })

  const startServer = async () => {
    const server = hapi.server()
    await server.register(
      createEntraId(oidcConf, createEntraIdAuthProvider(oidcConf))
    )
    server.route([
      {
        method: 'GET',
        path: '/sign-in',
        options: { auth: false },
        handler: (request, h) =>
          request.server.plugins[OIDC_ENTRA_ID].signIn(
            asHapiRequest(request),
            h
          )
      },
      {
        method: 'POST',
        path: paths.auth.entraId.callback,
        options: { auth: false },
        handler: async (request, h) => {
          try {
            const session = await request.server.plugins[
              OIDC_ENTRA_ID
            ].completeSignIn(asHapiRequest(request), h)

            return session.profile
          } catch (error) {
            return h.response({ refused: error.cause.message }).code(401)
          }
        }
      }
    ])

    return server
  }

  /**
   * @param {Record<string, unknown>} claims
   * @returns {Promise<string>}
   */
  const signIdToken = (claims) =>
    new jose.SignJWT({
      sub: 'entra-subject',
      aud: 'test-entra-client-id',
      iss: httpsEntraId,
      ...claims
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-id' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKeyPem)

  /**
   * Signs in, with Entra ID returning an id token carrying `idTokenClaims`.
   * `nonce` in them stands for the nonce the authorize request sent.
   * @param {SetupServer} msw
   * @param {(sentNonce: string | null) => Record<string, unknown>} idTokenClaims
   */
  const signInReturning = async (msw, idTokenClaims) => {
    const server = await startServer()

    const signInResponse = await server.inject('/sign-in')
    const authorizeUrl = new URL(
      /** @type {string} */ (signInResponse.headers.location)
    )
    const sentNonce = authorizeUrl.searchParams.get('nonce')

    const idToken = await signIdToken(idTokenClaims(sentNonce))
    const accessToken = await signAccessToken(entraClaims)
    msw.use(
      http.post(`${httpsEntraId}/token`, () =>
        HttpResponse.json({
          access_token: accessToken,
          id_token: idToken,
          token_type: 'Bearer'
        })
      )
    )

    const response = await server.inject({
      method: 'POST',
      url: paths.auth.entraId.callback,
      payload: new URLSearchParams({
        code: 'the-code',
        state: authorizeUrl.searchParams.get('state') ?? ''
      }).toString(),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: /** @type {string[]} */ (signInResponse.headers['set-cookie'])
          .map((cookie) => cookie.split(';')[0])
          .join('; ')
      }
    })

    return { authorizeUrl, response }
  }

  // `allowInsecureRequests` only works on a configuration built by its own
  // copy of openid-client, so the stub's plain HTTP discovery needs one copy.
  it('uses the openid-client copy @defra/hapi-auth-oidc uses', () => {
    const require = createRequire(import.meta.url)
    const libraryRequire = createRequire(
      require.resolve('@defra/hapi-auth-oidc')
    )

    expect(libraryRequire.resolve('openid-client')).toBe(
      require.resolve('openid-client')
    )
  })

  it('sends a regulator to an Entra ID served over HTTPS', async () => {
    const server = await startServer()

    const response = await server.inject('/sign-in')
    const authorizeUrl = new URL(
      /** @type {string} */ (response.headers.location)
    )

    expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(
      `${httpsEntraId}/authorize`
    )
  })

  it('sends a nonce to an Entra ID that does not advertise PKCE', async ({
    msw
  }) => {
    const { authorizeUrl } = await signInReturning(msw, (nonce) => ({
      nonce
    }))

    expect(authorizeUrl.searchParams.get('nonce')).toStrictEqual(
      expect.any(String)
    )
  })

  it('signs in when the id token carries back the nonce the sign in sent', async ({
    msw
  }) => {
    const { response } = await signInReturning(msw, (nonce) => ({ nonce }))

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.payload)).toStrictEqual({
      id: 'entra-user-id',
      email: 'jane.doe@example.com'
    })
  })

  it.for([
    { when: 'another nonce', claims: { nonce: 'another-nonce' } },
    { when: 'no nonce', claims: {} }
  ])('refuses an id token carrying $when', async ({ claims }, { msw }) => {
    const { response } = await signInReturning(msw, () => claims)

    expect(response.statusCode).toBe(401)
    expect(JSON.parse(response.payload).refused).toMatch(/"nonce"/)
  })
})
