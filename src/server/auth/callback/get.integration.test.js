import * as jose from 'jose'
import { config } from '#config/config.js'
import { SIGN_IN_PROVIDER_COOKIE } from '#server/auth/helpers/sign-in-provider.js'
import { OIDC_DEFRA_ID } from '#server/auth/plugins/defra-id.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  extractCookieValues,
  findSetCookie
} from '#server/common/test-helpers/cookie-helper.js'
import { identityHandler } from '#server/common/test-helpers/identity-helper.js'
import { beforeEach, it } from '#vite/fixtures/fresh-server.js'
import { http, HttpResponse } from 'msw'
import { describe, expect, vi } from 'vitest'
import { createPrivateKey, generateKeyPairSync, randomUUID } from 'node:crypto'

/**
 * @import { ServerInjectResponse } from '@hapi/hapi'
 * @import { AzureB2CTokenParams } from '#server/auth/types/auth.js'
 */

const mock = {
  cdpAuditing: vi.fn()
}

vi.spyOn(metrics.signIn, 'failure').mockResolvedValue()
vi.spyOn(metrics.signIn, 'success').mockResolvedValue()
vi.spyOn(metrics.signIn, 'successNonInitialUser').mockResolvedValue()

vi.mock(import('@defra/cdp-auditing'), () => ({
  audit: (...args) => mock.cdpAuditing(...args)
}))

/**
 * What Defra ID's Azure B2C returns when the client id is a requested scope.
 * @param {string} idToken
 * @returns {AzureB2CTokenParams}
 */
const azureB2CTokenResponse = (idToken) => ({
  access_token: 'access-token',
  expires_in: 3600,
  expires_on: 1793900000,
  id_token: idToken,
  id_token_expires_in: 1200,
  not_before: 1793896400,
  profile_info: 'profile-info',
  refresh_token: 'refresh-token',
  refresh_token_expires_in: 86400,
  resource: 'test-client-id',
  scope: 'test-client-id offline_access openid',
  token_type: 'Bearer'
})

const performSignInFlow = async (
  server,
  mswServer,
  {
    idToken,
    publicKey,
    cookie = '',
    referer = undefined,
    tokenResponse = azureB2CTokenResponse(idToken),
    tokenStatus = statusCodes.ok,
    tokenBody = JSON.stringify(tokenResponse)
  }
) => {
  const signInResponse = await server.inject({
    method: 'GET',
    url: '/login',
    headers: referer ? { referer } : {}
  })
  const ssoUrl = new URL(signInResponse.headers['location'])

  // The bell state cookie, and the session holding any recorded referrer
  const signInCookies = extractCookieValues(
    signInResponse.headers['set-cookie']
  )

  mswServer.use(
    http.post('http://defra-id.auth/token', () =>
      HttpResponse.text(tokenBody, { status: tokenStatus })
    )
  )

  mswServer.use(
    http.get('http://defra-id.auth/.well-known/jwks.json', () => {
      return HttpResponse.json({
        keys: [{ ...publicKey, kid: 'test-key-id' }]
      })
    })
  )

  const stateParam = ssoUrl.searchParams.get('state')
  const code = randomUUID()
  return await server.inject({
    method: 'GET',
    url: `/auth/callback?state=${stateParam}&code=${code}&refresh=1`,
    headers: {
      cookie: [...signInCookies, cookie].filter(Boolean).join('; ')
    }
  })
}

const regulatorBrowserCookie = `${SIGN_IN_PROVIDER_COOKIE}=${OIDC_ENTRA_ID}`

/**
 * @param {ServerInjectResponse} response
 */
const signInProviderCookieFrom = (response) =>
  findSetCookie(response.headers['set-cookie'], SIGN_IN_PROVIDER_COOKIE)

async function generateIdToken(/** @type {Record<string, unknown>} */ payload) {
  const { privateKey: privateKeyObject, publicKey: publicKeyObject } =
    generateKeyPairSync('rsa', { modulusLength: 4096 })

  const publicKey = publicKeyObject.export({ format: 'jwk' })
  const privateKeyPem = privateKeyObject.export({
    type: 'pkcs8',
    format: 'pem'
  })

  const jwt = await new jose.SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key-id' })
    .setExpirationTime('2h')
    .sign(createPrivateKey(privateKeyPem))

  return { idToken: jwt, publicKey }
}

describe('/auth/callback - GET integration', async () => {
  const idTokenAndPublicKey = await generateIdToken({
    sub: 'user-id',
    email: 'user@email.com'
  })

  beforeEach(({ msw }) => {
    msw.use(identityHandler())
  })

  describe('on successful return from Defra ID - unlinked organisation', () => {
    beforeEach(({ msw }) => {
      const backendUrl = config.get('eprBackendUrl')
      msw.use(
        http.get(`${backendUrl}/v1/me/organisations`, () => {
          return HttpResponse.json({
            organisations: {
              current: {
                id: 'organisation-id',
                name: 'company-name'
              },
              linked: null,
              unlinked: []
            }
          })
        })
      )
    })

    it('redirects to account linking page', async ({ server, msw }) => {
      const response = await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/account/linking')
    })

    it('forgets that this browser signed in as a regulator', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        cookie: regulatorBrowserCookie
      })

      expect(signInProviderCookieFrom(response)).toContain('Max-Age=0')
    })

    it('records sign in success metric', async ({ server, msw }) => {
      await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(metrics.signIn.success).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.success).toHaveBeenCalledWith('defra-id')
    })

    it('audits a successful sign in attempt', async ({ server, msw }) => {
      await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(mock.cdpAuditing).toHaveBeenCalledTimes(1)
      expect(mock.cdpAuditing).toHaveBeenCalledWith({
        event: {
          category: 'access',
          action: 'sign-in'
        },
        context: {
          oidcProvider: OIDC_DEFRA_ID
        },
        user: {
          id: 'user-id',
          email: 'user@email.com'
        }
      })
    })
  })

  describe('on successful return from Defra ID - linked organisation', () => {
    const userOrganisationsResponse = {
      organisations: {
        current: { id: 'organisation-id', name: 'company-name' },
        linked: {
          id: 'linked-org-id',
          orgId: '11111111',
          name: 'Linked Company',
          linkedBy: { id: 'user-id', email: 'user@email.com' },
          linkedAt: '2025-01-01T00:00:00.000Z'
        },
        unlinked: []
      }
    }

    beforeEach(({ msw }) => {
      const backendUrl = config.get('eprBackendUrl')

      msw.use(
        http.get(`${backendUrl}/v1/me/organisations`, () => {
          return HttpResponse.json(userOrganisationsResponse)
        }),
        http.put(
          `${backendUrl}/organisations/:organisationNumber/user`,
          () => new HttpResponse(null, { status: 204 })
        )
      )
    })

    it('redirects to organisation dashboard', async ({ server, msw }) => {
      const response = await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/organisations/11111111')
    })

    it('returns to the page the sign in started from', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        referer: 'http://localhost:3000/some/prior/page'
      })

      expect(response.headers['location']).toBe('/some/prior/page')
    })

    it('ignores a sign in started from another site and lands on the organisation dashboard', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        referer: 'https://www.gov.uk/some/guidance/page'
      })

      expect(response.headers['location']).toBe('/organisations/11111111')
    })

    it('forgets that this browser signed in as a regulator', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        cookie: regulatorBrowserCookie
      })

      expect(signInProviderCookieFrom(response)).toContain('Max-Age=0')
    })

    it('calls add user to organisation API with the linked organisation number', async ({
      server,
      msw
    }) => {
      const backendUrl = config.get('eprBackendUrl')
      let capturedOrganisationNumber

      msw.use(
        http.get(`${backendUrl}/v1/me/organisations`, () => {
          return HttpResponse.json(userOrganisationsResponse)
        }),
        http.put(
          `${backendUrl}/organisations/:organisationNumber/user`,
          ({ params }) => {
            capturedOrganisationNumber = params.organisationNumber
            return new HttpResponse(null, { status: 204 })
          }
        )
      )

      await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(capturedOrganisationNumber).toBe('11111111')
    })

    it('records sign in success metric', async ({ server, msw }) => {
      await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(metrics.signIn.success).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.success).toHaveBeenCalledWith('defra-id')
    })

    it('audits a successful sign in attempt', async ({ server, msw }) => {
      await performSignInFlow(server, msw, idTokenAndPublicKey)

      expect(mock.cdpAuditing).toHaveBeenCalledTimes(1)
      expect(mock.cdpAuditing).toHaveBeenCalledWith({
        event: {
          category: 'access',
          action: 'sign-in'
        },
        context: {
          oidcProvider: OIDC_DEFRA_ID
        },
        user: {
          id: 'user-id',
          email: 'user@email.com'
        }
      })
    })
  })

  describe('on unsuccessful attempt to invoke SSO callback from Defra ID', () => {
    let response

    beforeEach(async ({ server }) => {
      const code = randomUUID()
      response = await server.inject({
        method: 'GET',
        url: `/auth/callback?code=${code}&refresh=1` // does not supply state or other required parameters
      })
    })

    it('redirects user to start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/')
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.failure).toHaveBeenCalledWith('defra-id')
    })

    it('warns why sign in failed, as the browser lost its sign in cookie', ({
      server
    }) => {
      expect(server.loggerMocks.warn).toHaveBeenCalledExactlyOnceWith({
        message: 'User sign in failed',
        error: { message: 'Missing defra-id request token cookie' },
        event: { action: 'signInFailure', outcome: 'failure' }
      })
      expect(server.loggerMocks.error).not.toHaveBeenCalled()
    })
  })

  describe('on the user cancelling sign in at Defra ID', () => {
    it('warns why sign in failed', async ({ server }) => {
      const signInResponse = await server.inject({
        method: 'GET',
        url: '/login'
      })

      await server.inject({
        method: 'GET',
        url: '/auth/callback?error=access_denied&error_description=AADB2C90091',
        headers: {
          cookie: extractCookieValues(
            signInResponse.headers['set-cookie']
          ).join('; ')
        }
      })

      expect(server.loggerMocks.warn).toHaveBeenCalledExactlyOnceWith({
        message: 'User sign in failed',
        error: { message: 'App rejected: AADB2C90091' },
        event: { action: 'signInFailure', outcome: 'failure' }
      })
      expect(server.loggerMocks.error).not.toHaveBeenCalled()
    })
  })

  describe('on unverified id token received from Defra ID', () => {
    let response

    beforeEach(async ({ server, msw }) => {
      response = await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        idToken: 'invalidToken'
      })
    })

    it('redirects user to start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/')
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.failure).toHaveBeenCalledWith('defra-id')
    })
  })

  describe('on a token response without an access token', () => {
    let response

    beforeEach(async ({ server, msw }) => {
      const { access_token: _, ...withoutAccessToken } = azureB2CTokenResponse(
        idTokenAndPublicKey.idToken
      )

      response = await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        tokenResponse: withoutAccessToken
      })
    })

    it('redirects user to start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/')
    })

    it('logs why sign in failed and the token response keys, without the tokens', ({
      server
    }) => {
      expect(server.loggerMocks.error).toHaveBeenCalledExactlyOnceWith({
        message: 'User sign in failed',
        error: { message: 'Failed obtaining defra-id access token' },
        event: {
          action: 'signInFailure',
          outcome: 'failure',
          reason:
            'no access_token in token response, keys: [expires_in, expires_on, id_token, id_token_expires_in, not_before, profile_info, refresh_token, refresh_token_expires_in, resource, scope, token_type]'
        }
      })
    })
  })

  describe('on an error response from the token endpoint', () => {
    it('logs why sign in failed, without the response body', async ({
      server,
      msw
    }) => {
      await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        tokenBody: JSON.stringify({ error: 'invalid_grant' }),
        tokenStatus: statusCodes.badRequest
      })

      expect(server.loggerMocks.error).toHaveBeenCalledExactlyOnceWith({
        message: 'User sign in failed',
        error: { message: 'Failed obtaining defra-id access token' },
        event: { action: 'signInFailure', outcome: 'failure' }
      })
    })
  })

  describe('on an invalid token response', () => {
    it('logs why sign in failed, without the response body', async ({
      server,
      msw
    }) => {
      await performSignInFlow(server, msw, {
        ...idTokenAndPublicKey,
        tokenBody: '{"id_token":'
      })

      expect(server.loggerMocks.error).toHaveBeenCalledExactlyOnceWith({
        message: 'User sign in failed',
        error: {
          message:
            'Received invalid payload from defra-id access token endpoint'
        },
        event: { action: 'signInFailure', outcome: 'failure' }
      })
    })
  })

  describe('non-initial user metrics', () => {
    it('records signInSuccessNonInitialUser metric when user is not the linkedBy user', async ({
      server,
      msw
    }) => {
      const backendUrl = config.get('eprBackendUrl')
      msw.use(
        http.get(`${backendUrl}/v1/me/organisations`, () => {
          return HttpResponse.json({
            organisations: {
              current: { id: 'organisation-id', name: 'company-name' },
              linked: {
                id: 'linked-org-id',
                orgId: '11111111',
                name: 'Linked Company',
                linkedBy: {
                  id: 'original-linker-id',
                  email: 'linker@email.com'
                },
                linkedAt: '2025-01-01T00:00:00.000Z'
              },
              unlinked: []
            }
          })
        }),
        http.put(
          `${backendUrl}/organisations/:organisationNumber/user`,
          () => new HttpResponse(null, { status: 204 })
        )
      )

      const invitedUserToken = await generateIdToken({
        sub: 'invited-user-id',
        email: 'invited@email.com'
      })

      await performSignInFlow(server, msw, invitedUserToken)

      expect(metrics.signIn.successNonInitialUser).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.successNonInitialUser).toHaveBeenCalledWith(
        'defra-id'
      )
    })

    it('does not record signInSuccessNonInitialUser metric when user is the linkedBy user (initial user)', async ({
      server,
      msw
    }) => {
      const backendUrl = config.get('eprBackendUrl')
      msw.use(
        http.get(`${backendUrl}/v1/me/organisations`, () => {
          return HttpResponse.json({
            organisations: {
              current: { id: 'organisation-id', name: 'company-name' },
              linked: {
                id: 'linked-org-id',
                orgId: '11111111',
                name: 'Linked Company',
                linkedBy: { id: 'linker-user-id', email: 'linker@email.com' },
                linkedAt: '2025-01-01T00:00:00.000Z'
              },
              unlinked: []
            }
          })
        }),
        http.put(
          `${backendUrl}/organisations/:organisationNumber/user`,
          () => new HttpResponse(null, { status: 204 })
        )
      )

      const linkerToken = await generateIdToken({
        sub: 'linker-user-id',
        email: 'linker@email.com'
      })

      await performSignInFlow(server, msw, linkerToken)

      expect(metrics.signIn.successNonInitialUser).not.toHaveBeenCalled()
    })
  })
})
