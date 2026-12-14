/**
 * @import { SetupServer } from 'msw/node'
 * @import { HapiServer } from '#server/common/hapi-types.js'
 */
import { config } from '#config/config.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import { serveDownload } from '#server/common/test-helpers/serve-download.js'
import { it } from '#vite/fixtures/server.js'
import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

const registrationPath = '/organisations/500118/registrations/R26ER5001180041PL'

const registeredOnly = {
  kind: 'registered-only',
  path: `${registrationPath}/incomplete-loads/2026/records.csv`,
  disposition:
    'attachment; filename="R26ER5001180041PL-2026-incomplete-loads.csv"'
}

const downloads = [
  registeredOnly,
  {
    kind: 'accredited',
    path: `${registrationPath}/accreditations/2026/incomplete-loads/records.csv`,
    disposition:
      'attachment; filename="ACC26ER5001180041PL-2026-incomplete-loads.csv"'
  }
]

const csv =
  "Row ID,Linked from this year's row ID,Tonnage exported\n1001,,1.5\n"

const operator = buildMockAuth()

const regulator = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  profile: { id: 'entra-user-1', email: 'ines.harlow@example.gov.uk' },
  ...sessionIdentity(IDENTITIES.regulator)
})

/**
 * @param {SetupServer} msw
 * @param {{ path: string, disposition: string }} download
 */
const backendStreams = (msw, { path, disposition }) =>
  serveDownload(msw, `${config.get('eprBackendUrl')}${path}`, {
    body: csv,
    contentDisposition: disposition,
    contentType: 'text/csv; charset=utf-8'
  })

/**
 * @param {HapiServer} server
 * @param {string} url
 * @param {ReturnType<typeof buildMockAuth>} [auth]
 */
const visit = (server, url, auth = operator) =>
  server.inject({ method: 'GET', url, auth })

describe("a stream's incomplete loads download", () => {
  it.for(downloads)(
    'serves the $kind CSV the backend streams at the same address',
    async (download, { server, msw }) => {
      const requests = backendStreams(msw, download)

      const response = await visit(server, download.path)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.rawPayload.toString()).toBe(csv)
      expect(requests).toStrictEqual([
        `${config.get('eprBackendUrl')}${download.path}`
      ])
    }
  )

  it.for(downloads)(
    'passes the backend type and file name through for $kind',
    async (download, { server, msw }) => {
      backendStreams(msw, download)

      const response = await visit(server, download.path)

      expect(response.headers['content-type']).toBe('text/csv; charset=utf-8')
      expect(response.headers['content-disposition']).toBe(download.disposition)
    }
  )

  it('serves it as CSV, unnamed, where the backend named neither', async ({
    server,
    msw
  }) => {
    serveDownload(msw, `${config.get('eprBackendUrl')}${registeredOnly.path}`, {
      body: csv
    })

    const response = await visit(server, registeredOnly.path)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8')
    expect(response.headers['content-disposition']).toBeUndefined()
  })

  it('serves a regulator too, leaving the backend to authorise', async ({
    server,
    msw
  }) => {
    backendStreams(msw, registeredOnly)

    const response = await visit(server, registeredOnly.path, regulator)

    expect(response.statusCode).toBe(statusCodes.ok)
  })

  it('shows the not found page where the backend has no loads to list', async ({
    server,
    msw
  }) => {
    msw.use(
      http.get(`${config.get('eprBackendUrl')}${registeredOnly.path}`, () =>
        HttpResponse.json(
          {
            errors: [
              {
                status: '404',
                code: 'no-submitted-summary-log',
                title: 'The stream has no submitted summary log'
              }
            ]
          },
          {
            status: statusCodes.notFound,
            headers: { 'content-type': 'application/vnd.api+json' }
          }
        )
      )
    )

    const response = await visit(server, registeredOnly.path)

    expect(response.statusCode).toBe(statusCodes.notFound)
    expect(response.result).toContain('Page not found')
  })

  it.for([
    `${registrationPath}/incomplete-loads/twenty/records.csv`,
    `${registrationPath}/accreditations/twenty/incomplete-loads/records.csv`
  ])(
    'answers not found for a year that is not a year: %s',
    async (notAYear, { server }) => {
      const response = await visit(server, notAYear)

      expect(response.statusCode).toBe(statusCodes.notFound)
    }
  )
})
