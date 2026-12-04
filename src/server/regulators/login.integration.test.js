import { config } from '#config/config.js'
import {
  ENTRA_ID_SIGN_IN_COOKIE,
  SELECT_ACCOUNT_QUERY
} from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { findSetCookie } from '#server/common/test-helpers/cookie-helper.js'
import { metrics } from '#server/common/helpers/metrics/index.js'

/**
 * @import { HapiServer } from '#server/common/hapi-types.js'
 */
import { it } from '#vite/fixtures/server.js'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'

vi.spyOn(metrics.signIn, 'attempted').mockResolvedValue()

describe('#regulatorsLoginController - integration', () => {
  beforeAll(() => {
    config.set('featureFlags.regulatorAccess', true)
  })

  afterAll(() => {
    config.set('featureFlags.regulatorAccess', false)
  })

  describe('regulators login flow', () => {
    const languages = [
      { lang: 'cy', url: '/cy/regulators/login' },
      { lang: 'en', url: '/regulators/login' }
    ]

    it.for(languages)(
      'should redirect to oidc provider (lang: $lang)',
      async ({ url }, { server }) => {
        const response = await server.inject({
          method: 'GET',
          url
        })

        expect(response.statusCode).toBe(statusCodes.found)

        const redirectUrl = new URL(
          /** @type {string} */ (response.headers.location)
        )

        expect(redirectUrl.host).toBe('entra-id.auth')
        expect(redirectUrl.pathname).toBe('/authorize')
      }
    )

    it.for(languages)(
      'records sign in attempt metric (lang: $lang)',
      async ({ url }, { server }) => {
        await server.inject({
          method: 'GET',
          url
        })

        expect(metrics.signIn.attempted).toHaveBeenCalledTimes(1)
        expect(metrics.signIn.attempted).toHaveBeenCalledWith('entra-id')
      }
    )
  })

  describe('the way Entra ID returns the code', () => {
    // An Entra ID code can outgrow the query string the CDP firewall allows
    it('asks Entra ID to post the code back rather than put it in the address', async ({
      server
    }) => {
      const response = await server.inject({
        method: 'GET',
        url: '/regulators/login'
      })

      const authorizeUrl = new URL(
        /** @type {string} */ (response.headers.location)
      )

      expect(authorizeUrl.searchParams.get('response_mode')).toBe('form_post')
      expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
        'http://localhost:3000/auth/callback/entra'
      )
    })

    it('keeps the sign in cookie on the cross-site post that brings the code back', async ({
      server
    }) => {
      const response = await server.inject({
        method: 'GET',
        url: '/regulators/login'
      })

      const signInCookie = findSetCookie(
        response.headers['set-cookie'],
        ENTRA_ID_SIGN_IN_COOKIE
      )

      expect(signInCookie).toContain('SameSite=None')
      expect(signInCookie).toContain('Secure')
    })
  })

  describe('the account prompt in the authorize request', () => {
    /**
     * @param {HapiServer} server
     * @param {string} url
     */
    const promptAskedFor = async (server, url) => {
      const response = await server.inject({ method: 'GET', url })

      return new URL(
        /** @type {string} */ (response.headers.location)
      ).searchParams.get('prompt')
    }

    it('asks Entra ID for an account picker when the sign in is marked for one', async ({
      server
    }) => {
      await expect(
        promptAskedFor(server, `/regulators/login?${SELECT_ACCOUNT_QUERY}`)
      ).resolves.toBe('select_account')
    })

    it('asks for no picker on an ordinary sign in, so a regulator with one account is not interrupted', async ({
      server
    }) => {
      await expect(
        promptAskedFor(server, '/regulators/login')
      ).resolves.toBeNull()
    })
  })
})
