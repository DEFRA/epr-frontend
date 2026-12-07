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

/**
 * @param {HapiServer} server
 * @param {string} url
 */
const signIn = (server, url) => server.inject({ method: 'GET', url })

/**
 * @param {HapiServer} server
 * @param {string} url
 */
const authorizeUrlFor = async (server, url) =>
  new URL(/** @type {string} */ ((await signIn(server, url)).headers.location))

describe('#regulatorsLoginController - integration, with Entra ID posting the code back', () => {
  beforeAll(() => {
    config.set('featureFlags.regulatorAccess', true)
    config.set('featureFlags.entraFormPost', true)
  })

  afterAll(() => {
    config.set('featureFlags.regulatorAccess', false)
    config.set('featureFlags.entraFormPost', false)
  })

  it('redirects to Entra ID', async ({ server }) => {
    const response = await signIn(server, '/regulators/login')
    const authorizeUrl = new URL(
      /** @type {string} */ (response.headers.location)
    )

    expect(response.statusCode).toBe(statusCodes.found)
    expect(authorizeUrl.host).toBe('entra-id.auth')
    expect(authorizeUrl.pathname).toBe('/authorize')
  })

  it('records sign in attempt metric', async ({ server }) => {
    await signIn(server, '/regulators/login')

    expect(metrics.signIn.attempted).toHaveBeenCalledWith('entra-id')
  })

  // An Entra ID code can outgrow the query string the CDP firewall allows
  it('asks Entra ID to post the code back rather than put it in the address', async ({
    server
  }) => {
    const authorizeUrl = await authorizeUrlFor(server, '/regulators/login')

    expect(authorizeUrl.searchParams.get('response_mode')).toBe('form_post')
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/auth/callback/entra'
    )
  })

  it('keeps the sign in cookie on the cross-site post that brings the code back', async ({
    server
  }) => {
    const response = await signIn(server, '/regulators/login')

    const signInCookie = findSetCookie(
      response.headers['set-cookie'],
      ENTRA_ID_SIGN_IN_COOKIE
    )

    expect(signInCookie).toContain('SameSite=None')
    expect(signInCookie).toContain('Secure')
  })

  it('asks Entra ID for an account picker when the sign in is marked for one', async ({
    server
  }) => {
    const authorizeUrl = await authorizeUrlFor(
      server,
      `/regulators/login?${SELECT_ACCOUNT_QUERY}`
    )

    expect(authorizeUrl.searchParams.get('prompt')).toBe('select_account')
  })

  it('asks for no picker on an ordinary sign in', async ({ server }) => {
    const authorizeUrl = await authorizeUrlFor(server, '/regulators/login')

    expect(authorizeUrl.searchParams.get('prompt')).toBeNull()
  })
})
