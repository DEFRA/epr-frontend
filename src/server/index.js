import { config } from '#config/config.js'
import { nunjucksConfig } from '#config/nunjucks/nunjucks.js'
import { blockUnauthorisedWrites } from '#server/auth/block-unauthorised-writes.js'
import { takeConfirmedChoice } from '#server/common/analytics/consent.js'
import { getOidcConfiguration } from '#server/auth/helpers/get-oidc-configuration.js'
import { createSessionCookie } from '#server/auth/helpers/session-cookie.js'
import { getVerifyToken } from '#server/auth/helpers/verify-token.js'
import {
  createDefraId,
  createDefraIdAuthProvider,
  OIDC_DEFRA_ID
} from '#server/auth/plugins/defra-id.js'
import {
  createEntraId,
  createEntraIdAuthProvider,
  OIDC_ENTRA_ID
} from '#server/auth/plugins/entra-id.js'
import { contentSecurityPolicy } from '#server/common/helpers/content-security-policy.js'
import { catchAll } from '#server/common/helpers/errors.js'
import { requestLogger } from '#server/common/helpers/logging/request-logger.js'
import { naturalKeyRedirect } from '#server/common/helpers/natural-keys/natural-key-redirect.js'
import { setupProxy } from '#server/common/helpers/proxy/setup-proxy.js'
import { pulse } from '#server/common/helpers/pulse.js'
import { requestTracing } from '#server/common/helpers/request-tracing.js'
import { secureContext } from '#server/common/helpers/secure-context/index.js'
import { getCacheEngine } from '#server/common/helpers/session-cache/cache-engine.js'
import { sessionCache } from '#server/common/helpers/session-cache/session-cache.js'
import { userAgentProtection } from '#server/common/helpers/useragent-protection.js'
import { boomErrorLogger } from '#server/plugins/boom-error-logger.js'
import { paths } from '#server/paths.js'
import wasteOrganisationsFixture from '#server/common/helpers/waste-organisations/fixtures/in-memory.json' with { type: 'json' }
import { createWasteOrganisationsPlugin } from '#server/common/helpers/waste-organisations/waste-organisations.plugin.js'
import { metrics } from '@defra/cdp-metrics'
import Crumb from '@hapi/crumb'
import hapi from '@hapi/hapi'
import Scooter from '@hapi/scooter'
import path from 'path'
import { initI18n } from './common/helpers/i18n/i18n.js'
import { i18nPlugin } from './common/helpers/i18next.js'
import { router } from './router.js'

/**
 * @param {CreateServerOptions} [options]
 */
export async function createServer(options = {}) {
  setupProxy()

  /** @satisfies {RouteOptions} */
  const routes = {
    validate: {
      options: {
        abortEarly: false
      }
    },
    files: {
      relativeTo: path.resolve(config.get('root'), '.public')
    },
    security: {
      hsts: {
        includeSubDomains: true,
        maxAge: 31536000,
        preload: false
      },
      noSniff: true,
      referrer: 'strict-origin-when-cross-origin',
      xframe: true,
      xss: 'enabled'
    },
    auth: { mode: /** @type {const} */ ('required') }
  }

  const server = /** @type {HapiServer} */ (
    hapi.server({
      port: config.get('port'),
      routes,
      router: {
        stripTrailingSlash: true
      },
      cache: [
        {
          name: config.get('session.cache.name'),
          engine: getCacheEngine(
            /** @type {Engine} */ (config.get('session.cache.engine'))
          )
        }
      ],
      state: {
        strictHeader: false
      }
    })
  )

  server.app.cache = server.cache({
    cache: config.get('session.cache.name'),
    expiresIn: config.get('session.cache.ttl'),
    segment: 'session'
  })

  const i18next = await initI18n()

  const plugins = [
    metrics,
    requestLogger,
    boomErrorLogger,
    requestTracing,
    secureContext,
    pulse,
    sessionCache,
    userAgentProtection, // Must be registered before Scooter to intercept malicious User-Agents
    Scooter,
    contentSecurityPolicy,
    createWasteOrganisationsPlugin({
      initialOrganisations:
        options.wasteOrganisations ??
        /** @type {WasteOrganisation[]} */ (
          wasteOrganisationsFixture.organisations
        )
    }),
    {
      plugin: i18nPlugin,
      options: {
        i18next,
        ignoreRoutes: ['/.well-known', '/favicon.ico', '/health', '/public']
      }
    }
  ]

  const defraIdAuthProvider = createDefraIdAuthProvider(
    getVerifyToken(
      await getOidcConfiguration(config.get('defraId.oidcConfigurationUrl'))
    )
  )

  /** @type {AuthProviders} */
  const authProviders = { [OIDC_DEFRA_ID]: defraIdAuthProvider }

  plugins.push(createDefraId(defraIdAuthProvider))

  if (config.get('featureFlags.regulatorAccess')) {
    const entraIdOidcConf = await getOidcConfiguration(
      config.get('entraId.oidcWellKnownConfigurationUrl')
    )
    const entraIdAuthProvider = createEntraIdAuthProvider(entraIdOidcConf)

    authProviders[OIDC_ENTRA_ID] = entraIdAuthProvider
    plugins.push(createEntraId(entraIdOidcConf, entraIdAuthProvider))
  }

  plugins.push(createSessionCookie(authProviders))

  plugins.push(nunjucksConfig)

  // CSRF protection
  plugins.push({
    plugin: Crumb,
    options: {
      cookieOptions: {
        isSecure: config.get('isProduction'),
        isHttpOnly: true,
        isSameSite: 'Strict'
      },
      skip: (request) => {
        const path = request.path
        return (
          path.startsWith('/health') ||
          path.startsWith('/public') ||
          path.startsWith('/.well-known') ||
          // Entra ID posts the sign in code here, cross-site
          path === paths.auth.entraId.callback ||
          path === '/favicon.ico'
        )
      }
    }
  })

  plugins.push(router)

  await server.register(plugins)

  server.ext('onPostAuth', blockUnauthorisedWrites)
  server.ext('onPostAuth', naturalKeyRedirect)
  server.ext('onPreResponse', catchAll)
  server.ext('onPreResponse', takeConfirmedChoice, { before: ['@hapi/yar'] })

  return server
}

/**
 * @import {RouteOptions} from '@hapi/hapi'
 * @import {Engine} from '#server/common/helpers/session-cache/cache-engine.js'
 * @import {HapiServer} from '#server/common/hapi-types.js'
 * @import {AuthProviders} from '#server/auth/types/auth-provider.js'
 * @import {WasteOrganisation} from '#server/common/helpers/waste-organisations/types.js'
 */

/**
 * @typedef {object} CreateServerOptions
 * @property {WasteOrganisation[]} [wasteOrganisations]
 */
