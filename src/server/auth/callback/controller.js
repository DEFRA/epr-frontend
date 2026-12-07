import { ACCOUNT_LINKING_PATH } from '#server/account/linking/controller.js'
import { addUserToOrganisation } from '#server/auth/helpers/add-user-to-organisation.js'
import { fetchIdentity } from '#server/auth/helpers/fetch-identity.js'
import { hashUserId } from '#server/auth/helpers/hash-user-id.js'
import { fetchUserOrganisations } from '#server/auth/helpers/fetch-user-organisations.js'
import {
  forgetSignInProvider,
  rememberSignInProvider
} from '#server/auth/helpers/sign-in-provider.js'
import {
  DEFRA_ID_SIGN_IN_COOKIE,
  OIDC_DEFRA_ID
} from '#server/auth/plugins/defra-id.js'
import {
  ENTRA_ID_SIGN_IN_COOKIE,
  OIDC_ENTRA_ID
} from '#server/auth/plugins/entra-id.js'
import { holdsNoRole } from '#server/auth/roles.js'
import { notAuthorisedView } from '#server/regulators/not-authorised/controller.js'
import { paths } from '#server/paths.js'
import { organisationPath } from '#server/reports/helpers/report-paths.js'
import { auditSignIn } from '#server/common/helpers/auditing/index.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { organisationNumberOf } from '#server/common/helpers/organisations/organisation-number-of.js'
import { getSafeRedirect } from '#utils/get-safe-redirect.js'
import { randomUUID } from 'node:crypto'

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { UserSession } from '#server/auth/types/session.js'
 */

/**
 * Returns the path and its Welsh localised variant
 * @param {string} path
 * @returns {[string, string]}
 */
const withWelsh = (path) => [path, `/cy${path}`]

/**
 * Auth callback controller
 * Handles the OAuth2/OIDC callback from Defra ID
 * Creates user session and sets session cookie
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const defraIdCallbackController = {
  options: {
    auth: { strategy: OIDC_DEFRA_ID, mode: 'try' }
  },
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    if (request.auth?.error) {
      logSignInFailure(request, request.auth.error)
      await metrics.signIn.failure(OIDC_DEFRA_ID)
    }

    if (request.auth.isAuthenticated) {
      const session = request.auth.credentials

      await applyBackendIdentity(session)

      const sessionId = randomUUID()
      await request.server.app.cache.set(sessionId, session)

      auditSignIn(OIDC_DEFRA_ID, session.profile.id, session.profile.email)
      await metrics.signIn.success(OIDC_DEFRA_ID)

      request.cookieAuth.set({ sessionId })
      forgetSignInProvider(h)

      request.logger.info({
        message: 'User has been successfully authenticated',
        event: {
          action: 'signInSuccess',
          reference: hashUserId(session.profile.id)
        }
      })

      const organisations = await fetchUserOrganisations(session.backendToken)

      if (!organisations.linked) {
        return h.redirect(ACCOUNT_LINKING_PATH)
      }

      const organisationNumber = organisationNumberOf(organisations.linked)

      await addUserToOrganisation(organisationNumber, session.backendToken)

      const isInitialUser =
        organisations.linked.linkedBy?.id === session.profile.id
      if (!isInitialUser) {
        await metrics.signIn.successNonInitialUser(OIDC_DEFRA_ID)
      }

      // Store linked organisation in session for navigation
      session.linkedOrganisationId = organisations.linked.id
      session.linkedOrganisationNumber = organisationNumber
      await request.server.app.cache.set(sessionId, session)

      const redirectUrl = referrerIfPresentElseDefault(
        request,
        request.localiseUrl(organisationPath({ organisationNumber }))
      )

      return h.redirect(redirectUrl)
    }

    return h.redirect(referrerIfPresentElseDefault(request, '/'))
  }
}

/**
 * Asks the backend who the newly authenticated identity is, and records the
 * answer on the session. Authentication establishes identity and grants
 * nothing; this is where a session learns what it may do.
 * @param {UserSession} session
 * @returns {Promise<void>}
 */
async function applyBackendIdentity(session) {
  const { role, scopes } = await fetchIdentity(session.backendToken)

  session.role = role
  session.scope = scopes
}

/**
 * Bell attaches the parsed token response to the error only when it carries
 * no access token; on its other failures the data is an error or raw bytes.
 * @param {unknown} data
 * @returns {data is Record<string, unknown>}
 */
const isParsedTokenResponse = (data) =>
  typeof data === 'object' &&
  data !== null &&
  !(data instanceof Error) &&
  !Buffer.isBuffer(data)

/**
 * @param {unknown} data
 * @returns {{ reason?: string }}
 */
const missingAccessTokenIn = (data) =>
  isParsedTokenResponse(data) && !data.access_token
    ? {
        reason: `no access_token in token response, keys: [${Object.keys(data)
          .toSorted((a, b) => a.localeCompare(b))
          .join(', ')}]`
      }
    : {}

/**
 * The user cancelled at Defra ID, or the browser no longer holds the sign in
 * cookie, as after the back button or from a bot.
 * @param {HapiRequest} request
 */
const isRoutineSignInFailure = (request) =>
  Boolean(request.query.error) || !request.state[DEFRA_ID_SIGN_IN_COOKIE]

/**
 * Logs why sign in failed and, when the token response lacked an access
 * token, its key names: the error bell raises carries the tokens.
 * @param {HapiRequest} request
 * @param {Error & { data?: unknown }} error
 */
const logSignInFailure = (request, error) => {
  const log = isRoutineSignInFailure(request)
    ? request.logger.warn
    : request.logger.error

  log.call(request.logger, {
    message: 'User sign in failed',
    error: { message: error.message },
    event: {
      action: 'signInFailure',
      outcome: 'failure',
      ...missingAccessTokenIn(error.data)
    }
  })
}

/**
 * The referrer stash is a queue, and a sign in that ends without redirecting
 * leaves its entry in it, so the newest entry is the one this sign in recorded.
 * @param {HapiRequest} request
 * @param {string} defaultPath
 */
function referrerIfPresentElseDefault(request, defaultPath) {
  const referrer = request.yar.flash('referrer')?.at(-1)

  const skipReferrers = [
    ...withWelsh(paths.start),
    ...withWelsh(paths.loggedOut),
    ...withWelsh(paths.regulators.loggedOut),
    ...withWelsh(paths.regulators.start),
    paths.auth.defraId.callback,
    paths.auth.entraId.callback
  ]

  const shouldSkipReferrer =
    referrer !== undefined && skipReferrers.includes(referrer)

  if (referrer && !shouldSkipReferrer) {
    return getSafeRedirect(referrer)
  }

  return getSafeRedirect(defaultPath)
}

/**
 * @param {HapiRequest} request
 * @param {UserSession} session
 */
const recordRefusedSignIn = async (request, session) => {
  await metrics.signIn.failure(OIDC_ENTRA_ID)

  request.logger.info({
    message: 'User has no role on this service, so no session was created',
    event: {
      action: 'signInRefused',
      reference: hashUserId(session.profile.id)
    }
  })
}

/**
 * The user cancelled at Entra ID, or the browser no longer holds the sign in
 * cookie, as after the back button or from a bot.
 * @param {HapiRequest} request
 */
const isRoutineEntraIdSignInFailure = (request) =>
  Boolean(
    /** @type {Record<string, string> | null} */ (request.payload)?.error
  ) || !request.state[ENTRA_ID_SIGN_IN_COOKIE]

/**
 * The reason Entra ID gave for refusing a sign in, such as an AADSTS code.
 * @param {Error & { error?: string, error_description?: string }} error
 * @returns {{ reason?: string }}
 */
const entraIdRefusalIn = (error) =>
  error.error
    ? {
        reason: `error=${error.error} error_description=${error.error_description}`
      }
    : {}

/**
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @returns {Promise<UserSession | undefined>}
 */
const completeEntraIdSignIn = async (request, h) => {
  try {
    return await request.server.plugins[OIDC_ENTRA_ID].completeSignIn(
      request,
      h
    )
  } catch (error) {
    const log = isRoutineEntraIdSignInFailure(request)
      ? request.logger.warn
      : request.logger.error

    log.call(request.logger, {
      message: 'User sign in failed',
      error: { message: error.message },
      event: {
        action: 'signInFailure',
        outcome: 'failure',
        ...entraIdRefusalIn(error)
      }
    })
    await metrics.signIn.failure(OIDC_ENTRA_ID)
    return undefined
  }
}

/**
 * Starts the session for a regulator Entra ID has signed in, or refuses one
 * holding no role.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @param {UserSession} session
 * @param {object} outcomes
 * @param {() => string} outcomes.landingUrl - read only once the sign in succeeds, as reading the referrer consumes it
 * @param {() => ResponseObject} outcomes.refusal - the response to a regulator holding no role
 */
const startRegulatorSession = async (
  request,
  h,
  session,
  { landingUrl, refusal }
) => {
  await applyBackendIdentity(session)

  if (holdsNoRole(session)) {
    await recordRefusedSignIn(request, session)
    return refusal()
  }

  const sessionId = randomUUID()
  await request.server.app.cache.set(sessionId, session)

  auditSignIn(OIDC_ENTRA_ID, session.profile.id, session.profile.email)
  await metrics.signIn.success(OIDC_ENTRA_ID)

  request.cookieAuth.set({ sessionId })
  rememberSignInProvider(h, session.provider)

  request.logger.info({
    message: 'User has been successfully authenticated',
    event: {
      action: 'signInSuccess',
      reference: hashUserId(session.profile.id)
    }
  })

  return h.redirect(landingUrl())
}

/**
 * Handles the code Entra ID sends back in the callback address, when
 * `featureFlags.entraFormPost` is off.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const entraIdCallbackController = {
  options: {
    auth: { strategy: OIDC_ENTRA_ID, mode: 'try' }
  },
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    if (request.auth?.error) {
      await metrics.signIn.failure(OIDC_ENTRA_ID)
    }

    if (request.auth.isAuthenticated) {
      return startRegulatorSession(request, h, request.auth.credentials, {
        landingUrl: () =>
          referrerIfPresentElseDefault(
            request,
            request.localiseUrl(paths.regulators.home)
          ),
        refusal: () => notAuthorisedView(request, h)
      })
    }

    return h.redirect(referrerIfPresentElseDefault(request, '/'))
  }
}

/**
 * Handles the code Entra ID posts back, when `featureFlags.entraFormPost` is
 * on.
 *
 * The post is cross-site, so the browser sends no `SameSite=Strict` cookie
 * with it: the referrer stash in yar is out of reach, and a regulator lands on
 * their home page.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const entraIdFormPostCallbackController = {
  options: {
    auth: false,
    // Entra ID posts here cross-site, so it carries no CSRF token
    plugins: { crumb: false },
    payload: { allow: 'application/x-www-form-urlencoded' }
  },
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    const session = await completeEntraIdSignIn(request, h)

    if (!session) {
      return h.redirect(paths.regulators.start)
    }

    // A page rendered into this cross-site post would get no cookie consent
    // cookie and, with crumb off here, no CSRF token for the cookie banner,
    // so a refused regulator is redirected to a GET page instead
    return startRegulatorSession(request, h, session, {
      landingUrl: () => paths.regulators.home,
      refusal: () => h.redirect(paths.regulators.notAuthorised)
    })
  }
}

export {
  defraIdCallbackController,
  entraIdCallbackController,
  entraIdFormPostCallbackController
}
