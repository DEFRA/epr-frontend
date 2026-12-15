import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { answersIncompleteLoadsCheck } from '#server/common/test-helpers/incomplete-loads-check.js'
import { answersSummaryLogUploadWindow } from '#server/common/test-helpers/summary-log-upload-window.js'
import { it } from '#vite/fixtures/server.js'
import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

/**
 * @import { SetupServer } from 'msw/node'
 */

const backendUrl = config.get('eprBackendUrl')

const organisationId = '6507f1f77bcf86cd79943901'
const registrationId = '6507f1f77bcf86cd79943902'
const accreditationId = '6507f1f77bcf86cd79943903'
const registrationNumber = 'R26ER5001180041PL'
const thisYear = new Date().getUTCFullYear()
const approvedThisYear = {
  current: 'approved',
  timeline: [{ status: 'approved', at: `${thisYear}-01-01T00:00:00.000Z` }]
}

const organisation = {
  id: organisationId,
  orgId: 500118,
  companyDetails: { name: 'Acme Recycling Ltd' },
  registrations: [
    {
      id: registrationId,
      registrationNumber,
      accreditationId,
      status: 'approved',
      material: 'plastic',
      wasteProcessingType: 'reprocessor'
    }
  ],
  accreditations: [
    {
      id: accreditationId,
      accreditationNumber: 'A26ER5001180114PL',
      validFrom: '2026-07-01',
      status: 'approved'
    }
  ]
}

const organisationView = {
  organisationNumber: 500118,
  name: 'Acme Recycling Ltd',
  registrations: {
    [registrationNumber]: {
      status: approvedThisYear,
      standingByDate: {
        [thisYear]: { [`${thisYear}-01-01`]: { standing: 'registeredOnly' } }
      },
      validFrom: '2026-01-01',
      material: 'plastic',
      submittedToRegulator: { code: 'ea' },
      wasteProcessingType: 'exporter',
      accreditations: {
        [thisYear]: {
          accreditationNumber: 'A26ER5001180114PL',
          status: approvedThisYear
        }
      }
    }
  }
}

const byIds = `/organisations/${organisationId}/registrations/${registrationId}`
const byNumbers = `/organisations/500118/registrations/${registrationNumber}`

const operator = buildMockAuth({ linkedOrganisationId: organisationId })

/**
 * @param {SetupServer} msw
 */
const backendHolds = (msw) => {
  answersIncompleteLoadsCheck(msw)
  answersSummaryLogUploadWindow(msw)
  msw.use(
    http.get(`${backendUrl}/v1/organisations/${organisationId}`, () =>
      HttpResponse.json(organisation)
    ),
    http.get(`${backendUrl}/organisations/500118`, () =>
      HttpResponse.json(organisationView)
    ),
    http.post(
      `${backendUrl}${byNumbers}/accreditations/${thisYear}/summary-log`,
      () =>
        HttpResponse.json({
          summaryLogId: 'sl-1',
          uploadId: 'up-1',
          uploadUrl: 'http://cdp/upload',
          statusUrl: 'http://cdp/status'
        })
    )
  )
}

describe('old summary-log page URLs', () => {
  it('sends the upload page on to its number URL, which starts an accredited upload', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const redirect = await server.inject({
      method: 'GET',
      url: `${byIds}/summary-logs/upload`,
      auth: operator
    })
    const yearRedirect = await server.inject({
      method: 'GET',
      url: /** @type {string} */ (redirect.headers.location),
      auth: operator
    })
    const page = await server.inject({
      method: 'GET',
      url: /** @type {string} */ (yearRedirect.headers.location),
      auth: operator
    })

    expect(redirect.statusCode).toBe(statusCodes.found)
    expect(redirect.headers.location).toBe(`${byNumbers}/summary-logs/upload`)
    expect(yearRedirect.headers.location).toBe(
      `${byNumbers}/accreditations/${thisYear}/summary-logs/upload`
    )
    expect(page.statusCode).toBe(statusCodes.ok)
    expect(page.result).toContain('http://cdp/upload')
  })

  it('sends an upload returning to an old status URL on, keeping Welsh', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const redirect = await server.inject({
      method: 'GET',
      url: `/cy${byIds}/summary-logs/sl-1`,
      auth: operator
    })

    expect(redirect.statusCode).toBe(statusCodes.found)
    expect(redirect.headers.location).toBe(`/cy${byNumbers}/summary-logs/sl-1`)
  })

  it('sends a submit posted to the old URL on with a 307', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    const { cookie, crumb } = await getCsrfToken(
      server,
      `${byNumbers}/summary-logs/upload`,
      { auth: operator }
    )

    const redirect = await server.inject({
      method: 'POST',
      url: `${byIds}/summary-logs/sl-1/submit`,
      auth: operator,
      headers: { cookie },
      payload: { crumb }
    })

    expect(redirect.statusCode).toBe(statusCodes.temporaryRedirect)
    expect(redirect.headers.location).toBe(
      `${byNumbers}/summary-logs/sl-1/submit`
    )
  })
})
