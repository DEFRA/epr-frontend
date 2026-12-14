/**
 * @import { SetupServer } from 'msw/node'
 * @import { HapiServer } from '#server/common/hapi-types.js'
 */
import { config } from '#config/config.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { serveDownload } from '#server/common/test-helpers/serve-download.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import { it } from '#vite/fixtures/server.js'
import { afterAll, beforeAll, describe, expect } from 'vitest'

const registrationPath = '/organisations/500002/registrations/R26ER5000000002PA'
const path = `${registrationPath}/waste-records/download.csv`

const backendPath = `${registrationPath}/waste-records/export.csv`

const disposition =
  'attachment; filename="R26ER5000000002PA-waste-records-2026-09-08.csv"'

const csv = 'Row Id,Material\nrow-1,Paper\n'

const operator = buildMockAuth()

const regulator = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  profile: { id: 'entra-user-1', email: 'ines.harlow@example.gov.uk' },
  ...sessionIdentity(IDENTITIES.regulator)
})

/**
 * @param {SetupServer} msw
 * @param {{
 *   contentDisposition?: string | null,
 *   contentType?: string | null,
 *   status?: number
 * }} [answer]
 */
const backendStreams = (
  msw,
  {
    contentDisposition = disposition,
    contentType = 'text/csv; charset=utf-8',
    status = statusCodes.ok
  } = {}
) => {
  return serveDownload(msw, `${config.get('eprBackendUrl')}${backendPath}`, {
    body: csv,
    contentDisposition,
    contentType,
    status
  })
}

/**
 * @param {HapiServer} server
 * @param {ReturnType<typeof buildMockAuth>} auth
 */
const visit = (server, auth, url = `${path}?year=2026`) =>
  server.inject({ method: 'GET', url, auth })

describe('the waste records CSV download', () => {
  beforeAll(() => {
    config.set('featureFlags.regulatorAccess', true)
    config.set('featureFlags.wasteRecordsDownload', true)
  })

  afterAll(() => {
    config.set('featureFlags.regulatorAccess', false)
    config.set('featureFlags.wasteRecordsDownload', false)
  })

  it('serves the records a regulator asked for', async ({ server, msw }) => {
    backendStreams(msw)

    const response = await visit(server, regulator)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.rawPayload.toString()).toBe(csv)
  })

  it('names the file as the backend named it', async ({ server, msw }) => {
    backendStreams(msw)

    const response = await visit(server, regulator)

    expect(response.headers['content-disposition']).toBe(disposition)
  })

  it('still serves the records where the backend named no file', async ({
    server,
    msw
  }) => {
    backendStreams(msw, { contentDisposition: null })

    const response = await visit(server, regulator)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers['content-disposition']).toBeUndefined()
  })

  it('takes the content type from the backend', async ({ server, msw }) => {
    backendStreams(msw, { contentType: 'text/plain; charset=utf-8' })

    const response = await visit(server, regulator)

    expect(response.headers['content-type']).toBe('text/plain; charset=utf-8')
  })

  it('serves it as CSV where the backend named no type', async ({
    server,
    msw
  }) => {
    backendStreams(msw, { contentType: null })

    const response = await visit(server, regulator)

    expect(response.headers['content-type']).toContain('text/csv')
  })

  it('sends a link that names no year to 2026', async ({ server, msw }) => {
    const requests = backendStreams(msw)

    const response = await visit(server, regulator, path)

    expect(response.statusCode).toBe(statusCodes.found)
    expect(response.headers.location).toBe(`${path}?year=2026`)
    expect(requests).toStrictEqual([])
  })

  it('keeps a Welsh link that names no year in Welsh', async ({
    server,
    msw
  }) => {
    backendStreams(msw)

    const response = await visit(server, regulator, `/cy${path}`)

    expect(response.headers.location).toBe(`/cy${path}?year=2026`)
  })

  it('keeps the rest of the query of a link that names no year', async ({
    server,
    msw
  }) => {
    backendStreams(msw)

    const response = await visit(server, regulator, `${path}?from=email`)

    expect(response.headers.location).toBe(`${path}?from=email&year=2026`)
  })

  it("asks the backend for the year's export", async ({ server, msw }) => {
    const requests = backendStreams(msw)

    await visit(server, regulator, `${path}?year=2027`)

    expect(requests).toStrictEqual([
      `${config.get('eprBackendUrl')}${backendPath}?year=2027`
    ])
  })

  it.for(['2023', 'next'])(
    'refuses year %s without asking the backend',
    async (year, { server, msw }) => {
      const requests = backendStreams(msw)

      const response = await visit(server, regulator, `${path}?year=${year}`)

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(requests).toStrictEqual([])
    }
  )

  it('does not exist for a year the backend refuses to export', async ({
    server,
    msw
  }) => {
    backendStreams(msw, { status: statusCodes.unprocessableEntity })

    const response = await visit(server, regulator, `${path}?year=2025`)

    expect(response.statusCode).toBe(statusCodes.notFound)
  })

  it('ignores a query parameter it does not know', async ({ server, msw }) => {
    const requests = backendStreams(msw)

    const response = await visit(server, regulator, `${path}?year=2027&lang=cy`)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(requests).toStrictEqual([
      `${config.get('eprBackendUrl')}${backendPath}?year=2027`
    ])
  })

  it('does not exist for an operator asking for a year it does not serve', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw)

    const response = await visit(server, operator, `${path}?year=next`)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(requests).toStrictEqual([])
  })

  it('does not exist while the records download is dark, whatever the year', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw)

    config.set('featureFlags.wasteRecordsDownload', false)
    const response = await visit(server, regulator, `${path}?year=next`)
    config.set('featureFlags.wasteRecordsDownload', true)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(requests).toStrictEqual([])
  })

  it('does not exist for an operator', async ({ server, msw }) => {
    const requests = backendStreams(msw)

    const response = await visit(server, operator)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(requests).toStrictEqual([])
  })

  it('does not exist for a regulator while the surface is off', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw)

    config.set('featureFlags.regulatorAccess', false)
    const response = await visit(server, regulator)
    config.set('featureFlags.regulatorAccess', true)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(requests).toStrictEqual([])
  })

  it('does not exist while the records download is dark', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw)

    config.set('featureFlags.wasteRecordsDownload', false)
    const response = await visit(server, regulator)
    config.set('featureFlags.wasteRecordsDownload', true)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(requests).toStrictEqual([])
  })

  // A refusal reaching the caller as 502 says the gateway broke, which sends
  // whoever reads the logs after the wrong thing.
  it('reports a backend refusal as that status, not as a gateway fault', async ({
    server,
    msw
  }) => {
    backendStreams(msw, { status: statusCodes.notFound })

    const response = await visit(server, regulator)

    expect(response.statusCode).toBe(statusCodes.notFound)
  })
})
