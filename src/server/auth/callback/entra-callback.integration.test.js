import * as jose from 'jose'
import { config } from '#config/config.js'
import { asHtml } from '#server/common/test-helpers/dom.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  assertUserSession,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import {
  IDENTITIES,
  identityHandler
} from '#server/common/test-helpers/identity-helper.js'
import { SIGN_IN_PROVIDER_COOKIE } from '#server/auth/helpers/sign-in-provider.js'
import { ANALYTICS_CONSENT_COOKIE } from '#server/common/analytics/consent.js'
import {
  switchAnalyticsOff,
  switchAnalyticsOn
} from '#server/common/test-helpers/analytics-helper.js'
import { chooseAnalytics } from '#server/common/test-helpers/consent-helper.js'
import {
  OIDC_ENTRA_ID,
  SELECT_ACCOUNT_QUERY
} from '#server/auth/plugins/entra-id.js'
import { paths } from '#server/paths.js'
import {
  extractCookieValues,
  findSetCookie,
  mergeCookies
} from '#server/common/test-helpers/cookie-helper.js'
import { ENTRA_ID_BASE_URL, beforeEach, it } from '#vite/fixtures/server.js'
import { load } from 'cheerio'
import { http, HttpResponse } from 'msw'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { createPrivateKey, generateKeyPairSync, randomUUID } from 'node:crypto'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { HapiServer } from '#server/common/hapi-types.js'
 */

const mock = {
  cdpAuditing: vi.fn()
}

vi.spyOn(metrics.signIn, 'failure').mockResolvedValue()
vi.spyOn(metrics.signIn, 'success').mockResolvedValue()

vi.mock(import('@defra/cdp-auditing'), () => ({
  audit: (...args) => mock.cdpAuditing(...args)
}))

const cookieHeaderFrom = (response) =>
  extractCookieValues(response.headers['set-cookie']).join('; ')

/**
 * The form Entra ID posts the code back in
 * @param {Record<string, string>} fields
 * @param {string} [cookie]
 */
const callbackPost = (fields, cookie) => ({
  method: 'POST',
  url: '/auth/callback/entra',
  payload: new URLSearchParams(fields).toString(),
  headers: {
    'content-type': 'application/x-www-form-urlencoded',
    ...(cookie ? { cookie } : {})
  }
})

/**
 * `jar` is mutated with the cookies each response sets. Pass the same jar to
 * two flows to sign in twice as one visitor; omit it and each flow is a new
 * visitor.
 */
const performSignInFlow = async (
  server,
  mswServer,
  tokenInfo,
  /** @type {{ cookie?: string }} */ jar = {}
) => {
  const { accessToken, idToken, publicKey } = tokenInfo
  const signInResponse = await server.inject({
    method: 'GET',
    url: '/regulators/login',
    headers: jar.cookie ? { cookie: jar.cookie } : {}
  })

  jar.cookie = mergeCookies(jar.cookie ?? '', cookieHeaderFrom(signInResponse))
  const ssoUrl = new URL(signInResponse.headers['location'])

  mswServer.use(
    http.post('http://entra-id.auth/token', () =>
      HttpResponse.json({
        access_token: accessToken,
        id_token: idToken ?? accessToken,
        token_type: 'Bearer'
      })
    )
  )

  mswServer.use(
    http.get('http://entra-id.auth/.well-known/jwks.json', () => {
      return HttpResponse.json({
        keys: [{ ...publicKey, kid: 'test-key-id' }]
      })
    })
  )

  const response = await server.inject(
    callbackPost(
      { state: ssoUrl.searchParams.get('state') ?? '', code: randomUUID() },
      jar.cookie
    )
  )

  jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(response))

  return response
}

async function generateAccessToken(
  /** @type {Record<string, unknown>} */ payload
) {
  const { privateKey: privateKeyObject, publicKey: publicKeyObject } =
    generateKeyPairSync('rsa', { modulusLength: 4096 })

  const publicKey = publicKeyObject.export({ format: 'jwk' })
  const privateKeyPem = privateKeyObject.export({
    type: 'pkcs8',
    format: 'pem'
  })

  const jwt = await new jose.SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key-id' })
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(createPrivateKey(privateKeyPem))

  return { accessToken: jwt, publicKey }
}

describe('/auth/callback/entra - POST integration', async () => {
  beforeAll(() => {
    config.set('featureFlags.regulatorAccess', true)
  })

  afterAll(() => {
    config.set('featureFlags.regulatorAccess', false)
  })

  const claims = {
    sub: 'entra-subject',
    oid: 'entra-user-id',
    preferred_username: 'jane.doe@example.com',
    aud: 'test-entra-client-id',
    iss: ENTRA_ID_BASE_URL
  }

  // The application role rides on the token and this app never reads it. The
  // backend resolves it and answers over the identity endpoint, so every test
  // below varies that answer rather than the claim.
  const regulatorToken = await generateAccessToken({
    ...claims,
    roles: ['Waste.Regulator.Standard']
  })

  // An id token distinct from the access token, to tell which one a session keeps
  const { accessToken: idToken } = await generateAccessToken(claims)

  beforeEach(({ msw }) => {
    msw.use(identityHandler(IDENTITIES.regulator))
  })

  describe('on successful return from Entra ID - authorised regulator', () => {
    it('redirects to the regulators home page', async ({ server, msw }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/home')
    })

    it('creates a session', async ({ server, msw }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      const setCookieHeaders = []
        .concat(response.headers['set-cookie'] ?? [])
        .join(';')

      expect(setCookieHeaders).toContain('userSession=')
    })

    it('remembers for 30 days that this browser signed in as a regulator', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      const providerCookie = findSetCookie(
        response.headers['set-cookie'],
        SIGN_IN_PROVIDER_COOKIE
      )

      expect(providerCookie).toContain(
        `${SIGN_IN_PROVIDER_COOKIE}=${OIDC_ENTRA_ID};`
      )
      expect(providerCookie).toContain('Max-Age=2592000')
    })

    it('records sign in success metric', async ({ server, msw }) => {
      await performSignInFlow(server, msw, regulatorToken)

      expect(metrics.signIn.success).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.success).toHaveBeenCalledWith('entra-id')
    })

    it('audits a successful sign in attempt', async ({ server, msw }) => {
      await performSignInFlow(server, msw, regulatorToken)

      expect(mock.cdpAuditing).toHaveBeenCalledTimes(1)
      expect(mock.cdpAuditing).toHaveBeenCalledWith({
        event: {
          category: 'access',
          action: 'sign-in'
        },
        context: {
          oidcProvider: 'entra-id'
        },
        user: {
          id: 'entra-user-id',
          email: 'jane.doe@example.com'
        }
      })
    })
  })

  describe('on successful return from Entra ID - the tokens the session keeps', () => {
    const storedSession = async (server, msw) => {
      const cacheSet = vi.spyOn(server.app.cache, 'set')

      await performSignInFlow(server, msw, { ...regulatorToken, idToken })

      return assertUserSession(cacheSet.mock.calls[0][1])
    }

    it('presents the access token to the backend, because it carries the roles claim', async ({
      server,
      msw
    }) => {
      const session = await storedSession(server, msw)

      expect(session.backendToken).toBe(regulatorToken.accessToken)
    })

    it('keeps the id token for the logout hint', async ({ server, msw }) => {
      const session = await storedSession(server, msw)

      expect(session.idToken).toBe(idToken)
    })
  })

  describe('on successful return from Entra ID - the identity the session keeps', () => {
    const storedSession = async (server, msw) => {
      const cacheSet = vi.spyOn(server.app.cache, 'set')

      await performSignInFlow(server, msw, regulatorToken)

      return assertUserSession(cacheSet.mock.calls[0][1])
    }

    it('takes the role and scopes from the backend', async ({
      server,
      msw
    }) => {
      const session = await storedSession(server, msw)

      expect(session).toMatchObject(sessionIdentity(IDENTITIES.regulator))
    })
  })

  describe('on successful return from Entra ID - an identity the backend does not recognise', () => {
    beforeEach(({ msw }) => {
      msw.use(identityHandler(IDENTITIES.unrecognised))
    })

    /**
     * Signs in, then follows the redirect as the browser would.
     * @param {HapiServer} server
     * @param {SetupServer} msw
     */
    const notAuthorisedPageAfterSignIn = async (server, msw) => {
      const jar = {}
      const response = await performSignInFlow(server, msw, regulatorToken, jar)

      return server.inject({
        method: 'GET',
        url: /** @type {string} */ (response.headers['location']),
        headers: { cookie: jar.cookie }
      })
    }

    // A page rendered into Entra ID's cross-site post would get no cookie
    // consent cookie and no CSRF token for the cookie banner, so the post
    // redirects to a GET page instead
    it('redirects the refused regulator to the not-authorised page', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/not-authorised')
    })

    it('tells the refused regulator they have no access', async ({
      server,
      msw
    }) => {
      const page = await notAuthorisedPageAfterSignIn(server, msw)

      expect(page.statusCode).toBe(statusCodes.forbidden)

      const $ = load(asHtml(page.result))
      expect($('h1').text().trim()).toBe(
        'You do not have access to this service'
      )
      expect($('[data-testid="app-page-body"]').text()).toContain(
        'your account has no role in this service'
      )
    })

    it('names no identity provider to a reader who has just been refused', async ({
      server,
      msw
    }) => {
      const page = await notAuthorisedPageAfterSignIn(server, msw)

      expect(asHtml(page.result)).not.toMatch(/entra/i)
    })

    describe('with analytics on', () => {
      beforeAll(switchAnalyticsOn)

      afterAll(switchAnalyticsOff)

      it('lets the refused regulator answer the cookie banner on the not-authorised page', async ({
        server
      }) => {
        const cookie = await chooseAnalytics(server, {
          analytics: 'accepted',
          returnUrl: '/regulators/not-authorised'
        })

        expect(cookie).toContain(`${ANALYTICS_CONSENT_COOKIE}=`)
      })
    })

    it('creates no session', async ({ server, msw }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      expect(
        extractCookieValues(response.headers['set-cookie']).join(';')
      ).not.toContain('userSession=')
    })

    it('does not remember the refused user as a regulator', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      expect(
        findSetCookie(response.headers['set-cookie'], SIGN_IN_PROVIDER_COOKIE)
      ).toBeUndefined()
    })

    it('offers a sign in that asks which account to use', async ({
      server,
      msw
    }) => {
      const page = await notAuthorisedPageAfterSignIn(server, msw)

      const $ = load(asHtml(page.result))
      const href = $('[data-testid="sign-in-link"]').attr('href')

      expect(href).toBe(`/regulators/login?${SELECT_ACCOUNT_QUERY}`)
    })

    it('leaves the refused user unauthenticated on an operator route', async ({
      server,
      msw
    }) => {
      const response = await performSignInFlow(server, msw, regulatorToken)

      const operatorResponse = await server.inject({
        method: 'GET',
        url: `/organisations/${randomUUID()}`,
        headers: { cookie: cookieHeaderFrom(response) }
      })

      expect(operatorResponse.statusCode).toBe(statusCodes.found)
      expect(operatorResponse.headers['location']).toBe('/logged-out')
    })

    it('records sign in failure metric', async ({ server, msw }) => {
      await performSignInFlow(server, msw, regulatorToken)

      expect(metrics.signIn.success).not.toHaveBeenCalled()
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.failure).toHaveBeenCalledWith('entra-id')
    })

    it('does not audit a sign in', async ({ server, msw }) => {
      await performSignInFlow(server, msw, regulatorToken)

      expect(mock.cdpAuditing).not.toHaveBeenCalled()
    })
  })

  describe('after a signed in regulator’s session lapses', () => {
    /**
     * The browser sends everything sign in left it except the session cookie,
     * which expires long before the provider cookie does.
     * @param {HapiServer} server
     * @param {SetupServer} msw
     */
    const cookiesAfterLapse = async (server, msw) => {
      const jar = {}

      await performSignInFlow(server, msw, regulatorToken, jar)

      return jar.cookie
        .split('; ')
        .filter((cookie) => !cookie.startsWith('userSession='))
        .join('; ')
    }

    it('sends them from a page operators also use to the regulator signed-out page', async ({
      server,
      msw
    }) => {
      const response = await server.inject({
        method: 'GET',
        url: `/organisations/${randomUUID()}`,
        headers: { cookie: await cookiesAfterLapse(server, msw) }
      })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/logged-out')
    })

    it('keeps them in Welsh on the way to the regulator signed-out page', async ({
      server,
      msw
    }) => {
      const response = await server.inject({
        method: 'GET',
        url: `/cy/organisations/${randomUUID()}`,
        headers: { cookie: await cookiesAfterLapse(server, msw) }
      })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/cy/regulators/logged-out')
    })

    /**
     * Lapses the session, asks for `url`, then signs in again as one visitor.
     * @param {HapiServer} server
     * @param {SetupServer} msw
     * @param {{ method?: string, url: string, accept?: string }} request
     */
    const signInAgainAfterAsking = async (
      server,
      msw,
      { method, url, accept = 'text/html' }
    ) => {
      const jar = { cookie: await cookiesAfterLapse(server, msw) }

      const asked = await server.inject({
        method: method ?? 'GET',
        url,
        headers: { cookie: jar.cookie, accept }
      })
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(asked))

      return performSignInFlow(server, msw, regulatorToken, jar)
    }

    it('returns them to the page they asked for once they sign in again', async ({
      server,
      msw
    }) => {
      const url = `/organisations/${randomUUID()}?tab=reports`

      const response = await signInAgainAfterAsking(server, msw, { url })

      expect(response.headers['location']).toBe(url)
    })

    it('returns them to the Welsh page they asked for', async ({
      server,
      msw
    }) => {
      const url = `/cy/organisations/${randomUUID()}`

      const response = await signInAgainAfterAsking(server, msw, { url })

      expect(response.headers['location']).toBe(url)
    })

    it('lands them on the regulators home page when what they asked for was a form submission', async ({
      server,
      msw
    }) => {
      const response = await signInAgainAfterAsking(server, msw, {
        method: 'POST',
        url: `/organisations/${randomUUID()}/registrations/${randomUUID()}/accreditations/${randomUUID()}/packaging-recycling-notes/create`
      })

      expect(response.headers['location']).toBe('/regulators/home')
    })

    it('lands them on the regulators home page when what they asked for was not a page', async ({
      server,
      msw
    }) => {
      const response = await signInAgainAfterAsking(server, msw, {
        url: `/organisations/${randomUUID()}/waste-records/download`,
        accept: 'text/csv'
      })

      expect(response.headers['location']).toBe('/regulators/home')
    })

    it('forgets the page when they sign out, so the next sign in does not inherit it', async ({
      server,
      msw
    }) => {
      const jar = { cookie: await cookiesAfterLapse(server, msw) }
      const asked = await server.inject({
        method: 'GET',
        url: `/organisations/${randomUUID()}`,
        headers: { cookie: jar.cookie, accept: 'text/html' }
      })
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(asked))
      const loggedOut = await server.inject({
        method: 'GET',
        url: paths.logout,
        headers: { cookie: jar.cookie }
      })
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(loggedOut))

      const nextSignIn = await performSignInFlow(
        server,
        msw,
        regulatorToken,
        jar
      )

      expect(nextSignIn.headers['location']).toBe('/regulators/home')
    })

    it('forgets the page when the sign in fails, so the next sign in does not inherit it', async ({
      server,
      msw
    }) => {
      const jar = { cookie: await cookiesAfterLapse(server, msw) }
      const asked = await server.inject({
        method: 'GET',
        url: `/organisations/${randomUUID()}`,
        headers: { cookie: jar.cookie, accept: 'text/html' }
      })
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(asked))
      const failed = await server.inject(
        callbackPost({ code: randomUUID(), state: 'some-state' }, jar.cookie)
      )
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(failed))

      const nextSignIn = await performSignInFlow(
        server,
        msw,
        regulatorToken,
        jar
      )

      expect(nextSignIn.headers['location']).toBe('/regulators/home')
    })

    it('returns them there only once', async ({ server, msw }) => {
      const jar = { cookie: await cookiesAfterLapse(server, msw) }
      const asked = await server.inject({
        method: 'GET',
        url: `/organisations/${randomUUID()}`,
        headers: { cookie: jar.cookie, accept: 'text/html' }
      })
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(asked))
      await performSignInFlow(server, msw, regulatorToken, jar)

      const nextSignIn = await performSignInFlow(
        server,
        msw,
        regulatorToken,
        jar
      )

      expect(nextSignIn.headers['location']).toBe('/regulators/home')
    })

    it('forgets the page when the sign in is refused, so another account does not inherit it', async ({
      server,
      msw
    }) => {
      const jar = { cookie: await cookiesAfterLapse(server, msw) }
      const asked = await server.inject({
        method: 'GET',
        url: `/organisations/${randomUUID()}`,
        headers: { cookie: jar.cookie, accept: 'text/html' }
      })
      jar.cookie = mergeCookies(jar.cookie, cookieHeaderFrom(asked))
      msw.use(identityHandler(IDENTITIES.unrecognised))
      await performSignInFlow(server, msw, regulatorToken, jar)

      msw.use(identityHandler(IDENTITIES.regulator))
      const nextSignIn = await performSignInFlow(
        server,
        msw,
        regulatorToken,
        jar
      )

      expect(nextSignIn.headers['location']).toBe('/regulators/home')
    })

    it('sends them to the regulator signed-out page when they then sign out', async ({
      server,
      msw
    }) => {
      const response = await server.inject({
        method: 'GET',
        url: paths.logout,
        headers: { cookie: await cookiesAfterLapse(server, msw) }
      })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/logged-out')
    })
  })

  describe('on a code posted to the callback by a browser that did not start the sign in', () => {
    let response

    beforeEach(async ({ server }) => {
      response = await server.inject(
        callbackPost({ code: randomUUID(), state: 'some-state' })
      )
    })

    it('redirects user to the regulator start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.failure).toHaveBeenCalledWith('entra-id')
    })

    it('logs the failure as a warning, as a back button or a bot does this', ({
      server
    }) => {
      expect(server.loggerMocks.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'User sign in failed',
          event: expect.objectContaining({ action: 'signInFailure' })
        })
      )
      expect(server.loggerMocks.error).not.toHaveBeenCalled()
    })
  })

  describe('on an empty post to the callback', () => {
    it('redirects user to the regulator start page', async ({ server }) => {
      const response = await server.inject(callbackPost({}))

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })
  })

  describe('on Entra ID posting back that the user cancelled', () => {
    let response

    beforeEach(async ({ server }) => {
      const signInResponse = await server.inject({
        method: 'GET',
        url: '/regulators/login'
      })
      const state =
        new URL(
          /** @type {string} */ (signInResponse.headers['location'])
        ).searchParams.get('state') ?? ''

      response = await server.inject(
        callbackPost(
          {
            error: 'access_denied',
            error_description: 'AADSTS50126: Invalid username or password.',
            state
          },
          cookieHeaderFrom(signInResponse)
        )
      )
    })

    it('redirects user to the regulator start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })

    it('logs the reason Entra ID gave, as a warning', ({ server }) => {
      expect(server.loggerMocks.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'User sign in failed',
          event: expect.objectContaining({
            action: 'signInFailure',
            reason:
              'error=access_denied error_description=AADSTS50126: Invalid username or password.'
          })
        })
      )
      expect(server.loggerMocks.error).not.toHaveBeenCalled()
    })
  })

  describe('on Entra ID token response without an access token', () => {
    let response

    beforeEach(async ({ server, msw }) => {
      response = await performSignInFlow(server, msw, {
        accessToken: undefined,
        publicKey: regulatorToken.publicKey
      })
    })

    it('redirects user to the regulator start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.failure).toHaveBeenCalledWith('entra-id')
    })

    it('logs the failure as an error, with no reason from Entra ID', ({
      server
    }) => {
      expect(server.loggerMocks.error).toHaveBeenCalledWith({
        message: 'User sign in failed',
        error: { message: expect.any(String) },
        event: { action: 'signInFailure', outcome: 'failure' }
      })
    })
  })

  describe('on unverified access token received from Entra ID', () => {
    let response

    beforeEach(async ({ server, msw }) => {
      response = await performSignInFlow(server, msw, {
        ...regulatorToken,
        accessToken: 'invalidToken',
        idToken
      })
    })

    it('redirects user to the regulator start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledTimes(1)
      expect(metrics.signIn.failure).toHaveBeenCalledWith('entra-id')
    })
  })

  describe('on an access token issued by someone other than the provider the discovery document names', () => {
    let response

    // Differs from the accepted token in its `iss` claim alone. It is signed
    // by the key the JWKS endpoint answers with, so only the issuer check can
    // refuse it. Remove that check and this test signs a regulator in.
    beforeEach(async ({ server, msw }) => {
      const impostorToken = await generateAccessToken({
        ...claims,
        iss: 'https://login.microsoftonline.com/another-tenant/v2.0',
        roles: ['Waste.Regulator.Standard']
      })

      response = await performSignInFlow(server, msw, {
        ...impostorToken,
        idToken
      })
    })

    it('refuses the sign in and redirects to the regulator start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })

    it('creates no session', () => {
      expect(
        extractCookieValues(response.headers['set-cookie']).join(';')
      ).not.toContain('userSession=')
    })
  })

  describe('on a code posted back with a state other than the one the sign in sent', () => {
    let response

    beforeEach(async ({ server }) => {
      const signInResponse = await server.inject({
        method: 'GET',
        url: '/regulators/login'
      })

      response = await server.inject(
        callbackPost(
          { code: randomUUID(), state: 'a-forged-state' },
          cookieHeaderFrom(signInResponse)
        )
      )
    })

    it('refuses the sign in and redirects to the regulator start page', () => {
      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers['location']).toBe('/regulators/start')
    })

    it('records sign in failure metric', () => {
      expect(metrics.signIn.failure).toHaveBeenCalledWith('entra-id')
    })
  })

  describe('on a callback posted as JSON rather than the form Entra ID sends', () => {
    it('refuses it as an unsupported media type', async ({ server }) => {
      const response = await server.inject({
        method: 'POST',
        url: '/auth/callback/entra',
        payload: { code: randomUUID(), state: 'some-state' }
      })

      expect(response.statusCode).toBe(statusCodes.unsupportedMediaType)
    })
  })
})
