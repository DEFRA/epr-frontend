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
import { describe, expect } from 'vitest'

const registrationPath = '/organisations/500118/registrations/R26ER5001180041PL'

const registeredOnlyDownload = `${registrationPath}/incomplete-loads/2026/records.csv`

const csv = 'Row ID,Reason\n1001,Missing date\n'

const operator = buildMockAuth()

const regulator = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  profile: { id: 'entra-user-1', email: 'ines.harlow@example.gov.uk' },
  ...sessionIdentity(IDENTITIES.regulator)
})

const kinds = [
  {
    kind: 'registered-only',
    path: registeredOnlyDownload,
    disposition:
      'attachment; filename="R26ER5001180041PL-2026-incomplete-loads.csv"'
  },
  {
    kind: 'accredited',
    path: `${registrationPath}/accreditations/2026/incomplete-loads/records.csv`,
    disposition: 'attachment; filename="ACC123-2026-incomplete-loads.csv"'
  }
]

/**
 * The frontend mirrors the backend's addresses, so the path is the same.
 * @param {SetupServer} msw
 * @param {string} path
 * @param {{
 *   contentDisposition?: string | null,
 *   contentType?: string | null,
 *   status?: number
 * }} [answer]
 */
const backendStreams = (
  msw,
  path,
  {
    contentDisposition = null,
    contentType = 'text/csv; charset=utf-8',
    status = statusCodes.ok
  } = {}
) =>
  serveDownload(msw, `${config.get('eprBackendUrl')}${path}`, {
    body: csv,
    contentDisposition,
    contentType,
    status
  })

/**
 * @param {HapiServer} server
 * @param {string} url
 * @param {ReturnType<typeof buildMockAuth>} [auth]
 */
const visit = (server, url, auth = operator) =>
  server.inject({ method: 'GET', url, auth })

describe("the previous year's incomplete loads download", () => {
  it.for(kinds)(
    'serves an operator the $kind incomplete loads the backend streams, named as it named them',
    async ({ path, disposition }, { server, msw }) => {
      const requests = backendStreams(msw, path, {
        contentDisposition: disposition
      })

      const response = await visit(server, path)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.rawPayload.toString()).toBe(csv)
      expect(response.headers['content-type']).toContain('text/csv')
      expect(response.headers['content-disposition']).toBe(disposition)
      expect(requests).toStrictEqual([`${config.get('eprBackendUrl')}${path}`])
    }
  )

  it('serves a regulator too', async ({ server, msw }) => {
    const path = registeredOnlyDownload
    backendStreams(msw, path)

    const response = await visit(server, path, regulator)

    expect(response.statusCode).toBe(statusCodes.ok)
  })

  it('still serves the file where the backend named no file or type', async ({
    server,
    msw
  }) => {
    const path = registeredOnlyDownload
    backendStreams(msw, path, { contentType: null })

    const response = await visit(server, path)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers['content-type']).toContain('text/csv')
    expect(response.headers['content-disposition']).toBeUndefined()
  })

  it.for(kinds)(
    'is not found where the backend finds no $kind stream',
    async ({ path }, { server, msw }) => {
      backendStreams(msw, path, { status: statusCodes.notFound })

      const response = await visit(server, path)

      expect(response.statusCode).toBe(statusCodes.notFound)
    }
  )

  it.for([
    `${registrationPath}/incomplete-loads/twenty/records.csv`,
    `${registrationPath}/accreditations/twenty/incomplete-loads/records.csv`
  ])(
    'is not found for a year that is not a year: %s',
    async (notAYear, { server }) => {
      const response = await visit(server, notAYear)

      expect(response.statusCode).toBe(statusCodes.notFound)
    }
  )
})
