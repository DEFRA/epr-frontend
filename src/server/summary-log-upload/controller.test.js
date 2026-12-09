import { config } from '#config/config.js'
import { STANDING } from '#domain/registration.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import { answersIncompleteLoadsCheck } from '#server/common/test-helpers/incomplete-loads-check.js'
import { fetchRegistration } from '#server/common/helpers/organisations/fetch-registration.js'
import { initiateSummaryLogUpload } from '#server/common/helpers/upload/initiate-summary-log-upload.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  buildAccreditationView,
  buildOrganisationView,
  buildRegistrationView
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import { beforeEach, it } from '#vite/fixtures/server.js'
import Boom from '@hapi/boom'
import {
  getByLabelText,
  getByRole,
  getByText,
  queryByRole
} from '@testing-library/dom'
import * as cheerio from 'cheerio'
import { JSDOM } from 'jsdom'
import { HttpResponse } from 'msw'
import { describe, expect, vi } from 'vitest'

/**
 * @import { DOMWindow } from 'jsdom'
 * @import { RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 */

vi.mock(
  import('#server/common/helpers/organisations/fetch-registration.js'),
  () => ({
    fetchRegistration: vi.fn()
  })
)

vi.mock(
  import('#server/common/helpers/upload/initiate-summary-log-upload.js'),
  () => ({
    initiateSummaryLogUpload: vi.fn().mockResolvedValue({
      uploadUrl: 'http://cdp/upload',
      uploadId: 'cdp-upload-123',
      summaryLogId: 'sl-789'
    })
  })
)

const mockFetchRegistration = vi.mocked(fetchRegistration)

const thisYear = new Date().getUTCFullYear()

/**
 * @param {Partial<RegistrationView>} [overrides]
 */
const holdsRegistration = (overrides = {}) => {
  const registration = buildRegistrationView({
    status: {
      current: 'approved',
      timeline: [{ status: 'approved', at: `${thisYear}-01-01T00:00:00.000Z` }]
    },
    standingByDate: {
      [thisYear]: {
        [`${thisYear}-01-01`]: { standing: STANDING.REGISTERED_ONLY }
      }
    },
    accreditations: {},
    ...overrides
  })

  mockFetchRegistration.mockResolvedValue({
    organisation: buildOrganisationView(),
    registration
  })
}

vi.spyOn(metrics.journey, 'start').mockResolvedValue()
vi.spyOn(metrics.journey, 'end').mockResolvedValue()

const mockAuth = buildMockAuth({
  backendToken: toBackendToken('test-id-token')
})

const regulatorAuth = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  idToken: 'test-id-token',
  ...sessionIdentity(IDENTITIES.regulator)
})

describe('#summaryLogUploadController', () => {
  const organisationNumber = '500118'
  const registrationNumber = 'R26ER5001180041PL'
  const registrationPath = `/organisations/${organisationNumber}/registrations/${registrationNumber}`
  const registeredOnlyHomepage = `${registrationPath}/2027`
  const accreditedHomepage = `${registrationPath}/accreditations/2027`
  const url = `${registeredOnlyHomepage}/summary-logs/upload`

  const kinds = [
    {
      kind: 'registered-only',
      homepage: registeredOnlyHomepage,
      accredited: false
    },
    { kind: 'accredited', homepage: accreditedHomepage, accredited: true }
  ]

  beforeEach(({ msw }) => {
    vi.clearAllMocks()
    holdsRegistration()
    answersIncompleteLoadsCheck(msw)
  })

  it('should provide expected response', async ({ server }) => {
    const { statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })

    expect(statusCode).toBe(statusCodes.ok)
  })

  it.for(kinds)(
    'shows the year in the $kind page title',
    async ({ homepage }, { server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url: `${homepage}/summary-logs/upload`,
        auth: mockAuth
      })

      expect(result).toContain('Summary log: upload (2027) |')
    }
  )

  it.for(kinds)(
    'shows the year in the $kind heading',
    async ({ homepage }, { server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url: `${homepage}/summary-logs/upload`,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document

      expect(
        getByRole(getByRole(body, 'main'), 'heading', { level: 1 }).textContent
      ).toContain('Upload your summary log (2027)')
    }
  )

  it.for(kinds)(
    'links the $kind page back to the materials homepage for the year',
    async ({ homepage }, { server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url: `${homepage}/summary-logs/upload`,
        auth: mockAuth
      })

      const $ = cheerio.load(
        /** @type {string} */ (/** @type {unknown} */ (result))
      )

      expect($('.govuk-back-link').attr('href')).toBe(homepage)
    }
  )

  it.for(kinds)(
    'starts a $kind upload for the year',
    async ({ homepage, accredited }, { server }) => {
      await server.inject({
        method: 'GET',
        url: `${homepage}/summary-logs/upload`,
        auth: mockAuth
      })

      expect(initiateSummaryLogUpload).toHaveBeenCalledWith({
        keys: { organisationNumber, registrationNumber },
        year: 2027,
        accredited,
        redirectUrl: `${registrationPath}/summary-logs/{summaryLogId}`,
        backendToken: 'test-id-token'
      })
    }
  )

  it.for([
    `${registrationPath}/twenty/summary-logs/upload`,
    `${registrationPath}/accreditations/twenty/summary-logs/upload`
  ])(
    'answers not found for a year that is not a year: %s',
    async (notAYear, { server }) => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: notAYear,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.notFound)
      expect(initiateSummaryLogUpload).not.toHaveBeenCalled()
    }
  )

  describe('without a year in the address', () => {
    const yearless = `${registrationPath}/summary-logs/upload`

    it('sends a registered-only operator to the upload page for the latest registered year', async ({
      server
    }) => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url: yearless,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(
        `${registrationPath}/${thisYear}/summary-logs/upload`
      )
      expect(initiateSummaryLogUpload).not.toHaveBeenCalled()
    })

    it('sends an accredited operator to the accredited upload page for the latest registered year', async ({
      server
    }) => {
      holdsRegistration({
        standingByDate: {
          [thisYear]: {
            [`${thisYear}-01-01`]: { standing: STANDING.ACCREDITED }
          }
        },
        accreditations: { [thisYear]: buildAccreditationView() }
      })

      const { headers } = await server.inject({
        method: 'GET',
        url: yearless,
        auth: mockAuth
      })

      expect(headers.location).toBe(
        `${registrationPath}/accreditations/${thisYear}/summary-logs/upload`
      )
    })

    it('sends an operator to the current year ahead of a later one', async ({
      server
    }) => {
      vi.useFakeTimers({
        now: new Date('2027-01-05T10:00:00.000Z'),
        toFake: ['Date']
      })
      holdsRegistration({
        standingByDate: {
          2027: { '2027-01-01': { standing: 'registeredOnly' } },
          2028: { '2028-01-01': { standing: 'registeredOnly' } }
        }
      })

      try {
        const { headers } = await server.inject({
          method: 'GET',
          url: yearless,
          auth: mockAuth
        })

        expect(headers.location).toBe(
          `${registrationPath}/2027/summary-logs/upload`
        )
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps Welsh and the query string', async ({ server }) => {
      const { headers } = await server.inject({
        method: 'GET',
        url: `/cy${yearless}?from=report`,
        auth: mockAuth
      })

      expect(headers.location).toBe(
        `/cy${registrationPath}/${thisYear}/summary-logs/upload?from=report`
      )
    })
  })

  it('should render the upload form for an operator', async ({ server }) => {
    const { result } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })

    const $ = cheerio.load(
      /** @type {string} */ (/** @type {unknown} */ (result))
    )

    expect($('main form')).toHaveLength(1)
  })

  it('should not render the upload form for a regulator', async ({
    server
  }) => {
    const { result } = await server.inject({
      method: 'GET',
      url,
      auth: regulatorAuth
    })

    const $ = cheerio.load(
      /** @type {string} */ (/** @type {unknown} */ (result))
    )

    expect($('main form')).toHaveLength(0)
  })

  it('should not create a summary log for a regulator opening the page', async ({
    server
  }) => {
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: regulatorAuth
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(initiateSummaryLogUpload).not.toHaveBeenCalled()

    const $ = cheerio.load(
      /** @type {string} */ (/** @type {unknown} */ (result))
    )

    expect($('main h1').text()).toContain('Summary log')
  })

  it('should record the journey start when an operator opens the upload page', async ({
    server
  }) => {
    await server.inject({ method: 'GET', url, auth: mockAuth })

    expect(metrics.journey.start).toHaveBeenCalledWith(
      expect.anything(),
      JOURNEY.uploadSummaryLog,
      `${registrationNumber}/2027`
    )
  })

  it('should not record a journey start for a regulator opening the page', async ({
    server
  }) => {
    await server.inject({ method: 'GET', url, auth: regulatorAuth })

    expect(metrics.journey.start).not.toHaveBeenCalled()
  })

  it('should display error page without leaking backend error details', async ({
    server
  }) => {
    const uploadError = Boom.notFound(
      'Failed to fetch from backend at url: http://backend.url/v1/organisations/123/registrations/456/summary-logs: 404 Not Found'
    )
    vi.mocked(initiateSummaryLogUpload).mockRejectedValueOnce(uploadError)

    const { result } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })

    const $ = cheerio.load(
      /** @type {string} */ (/** @type {unknown} */ (result))
    )

    expect($('main h1').text()).toBe('Summary log upload error')
    expect($('main p').text()).toBe('Failed to initialise upload')

    expect(server.loggerMocks.error).toHaveBeenCalledWith({
      message: 'Failed to initiate summary log upload',
      err: uploadError,
      event: {
        category: 'upload',
        action: 'summary-log-upload-failed',
        reference: `organisationNumber=${organisationNumber}, registrationNumber=${registrationNumber}`
      }
    })
  })

  it('looks the registration up by its numbers', async ({ server }) => {
    await server.inject({ method: 'GET', url, auth: mockAuth })

    expect(mockFetchRegistration).toHaveBeenCalledWith({
      organisationNumber,
      registrationNumber,
      backendToken: 'test-id-token'
    })
  })

  describe('page content', () => {
    const introText =
      'You can upload the latest version of your summary log whenever you need to add or adjust waste records.'

    it('should render caption "Summary log"', async ({ server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(getByText(main, 'Summary log').className).toContain(
        'govuk-caption-xl'
      )
    })

    it('should render heading "Upload your summary log" as an h1', async ({
      server
    }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(
        getByRole(main, 'heading', {
          level: 1,
          name: /Upload your summary log/i
        })
      ).toBeDefined()
    })

    it('should render the intro as a lead paragraph', async ({ server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(getByText(main, introText).className).toContain('govuk-body-l')
    })

    it('should wrap the intro in an inset text component', async ({
      server
    }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(main.querySelector('.govuk-inset-text')?.textContent).toContain(
        introText
      )
    })

    it('should render file upload labelled "Choose XLSX file"', async ({
      server
    }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(getByLabelText(main, 'Choose XLSX file')).toBeDefined()
    })

    it('should render the file upload label in bold', async ({ server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(getByText(main, 'Choose XLSX file').className).toContain(
        'govuk-!-font-weight-bold'
      )
    })

    it('should render helper text below the file input', async ({ server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(
        getByText(
          main,
          'Your chosen file will be checked for errors, new data and data changes when you continue.'
        )
      ).toBeDefined()
    })

    it('should render a Continue button', async ({ server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(getByRole(main, 'button', { name: 'Continue' })).toBeDefined()
    })

    it('should not render accordion sections', async ({ server }) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const main = getByRole(body, 'main')

      expect(main.querySelector('.govuk-accordion')).toBeNull()
      expect(main.textContent).not.toContain('Why this is needed')
    })
  })

  describe("the previous year's incomplete loads", () => {
    const incompleteLoadsDownloads = {
      'registered-only': `${registrationPath}/incomplete-loads/2026/records.csv`,
      accredited: `${registrationPath}/accreditations/2026/incomplete-loads/records.csv`
    }

    const checks = {
      'registered-only': `${config.get('eprBackendUrl')}${registrationPath}/incomplete-loads/2026`,
      accredited: `${config.get('eprBackendUrl')}${registrationPath}/accreditations/2026/incomplete-loads`
    }

    /**
     * @param {unknown} result
     */
    const mainOf = (result) =>
      getByRole(
        new JSDOM(/** @type {string} */ (result)).window.document.body,
        'main'
      )

    /**
     * @param {InstanceType<DOMWindow['HTMLElement']>} main
     */
    const incompleteLoadsLink = (main) =>
      queryByRole(main, 'link', { name: /incomplete loads from 2026/i })

    it.for(kinds)(
      'asks the backend about the $kind stream for the year before',
      async ({ kind, homepage }, { server, msw }) => {
        const requests = answersIncompleteLoadsCheck(msw)

        await server.inject({
          method: 'GET',
          url: `${homepage}/summary-logs/upload`,
          auth: mockAuth
        })

        expect(requests).toStrictEqual([
          {
            url: checks[/** @type {keyof typeof checks} */ (kind)],
            accept: 'application/vnd.api+json'
          }
        ])
      }
    )

    it.for(kinds)(
      'links an exporter to the download on the $kind page when there are some',
      async ({ kind, homepage }, { server, msw }) => {
        answersIncompleteLoadsCheck(msw, { hasIncompleteLoads: true })

        const { result } = await server.inject({
          method: 'GET',
          url: `${homepage}/summary-logs/upload`,
          auth: mockAuth
        })

        const main = mainOf(result)

        expect(
          getByRole(main, 'heading', {
            level: 2,
            name: 'Incomplete loads from 2026'
          })
        ).toBeDefined()
        expect(incompleteLoadsLink(main)?.getAttribute('href')).toBe(
          incompleteLoadsDownloads[
            /** @type {keyof typeof incompleteLoadsDownloads} */ (kind)
          ]
        )
      }
    )

    it('shows no section when there are none', async ({ server, msw }) => {
      answersIncompleteLoadsCheck(msw, { hasIncompleteLoads: false })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const main = mainOf(result)

      expect(incompleteLoadsLink(main)).toBeNull()
      expect(main.textContent).not.toContain('Incomplete loads')
    })

    it.for([
      {
        description: 'answers not found for an empty accreditation slot',
        answer: () =>
          HttpResponse.json(
            { errors: [{ status: '404', code: 'not-found', title: 'Gone' }] },
            {
              status: 404,
              headers: { 'content-type': 'application/vnd.api+json' }
            }
          )
      },
      {
        description: 'fails',
        answer: () => new HttpResponse(null, { status: 500 })
      },
      {
        description: 'is unreachable',
        answer: () => HttpResponse.error()
      },
      {
        description: 'answers with a document it does not recognise',
        answer: () =>
          HttpResponse.json(
            { data: { attributes: {} } },
            { headers: { 'content-type': 'application/vnd.api+json' } }
          )
      }
    ])(
      'shows the upload form and no section when the backend $description',
      async ({ answer }, { server, msw }) => {
        answersIncompleteLoadsCheck(msw, { answer })

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: `${accreditedHomepage}/summary-logs/upload`,
          auth: mockAuth
        })

        const main = mainOf(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(getByRole(main, 'button', { name: 'Continue' })).toBeDefined()
        expect(incompleteLoadsLink(main)).toBeNull()
      }
    )

    it('logs a check that fails', async ({ server, msw }) => {
      answersIncompleteLoadsCheck(msw, {
        answer: () => new HttpResponse(null, { status: 500 })
      })

      await server.inject({ method: 'GET', url, auth: mockAuth })

      expect(server.loggerMocks.error).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Failed to check for incomplete loads',
          err: expect.objectContaining({ isBoom: true }),
          event: expect.objectContaining({
            action: 'check-incomplete-loads-failed',
            reference: `organisationNumber=${organisationNumber}, registrationNumber=${registrationNumber}, year=2026`
          })
        })
      )
    })

    it('does not log an empty accreditation slot', async ({ server, msw }) => {
      answersIncompleteLoadsCheck(msw, {
        answer: () => new HttpResponse(null, { status: 404 })
      })

      await server.inject({
        method: 'GET',
        url: `${accreditedHomepage}/summary-logs/upload`,
        auth: mockAuth
      })

      expect(server.loggerMocks.error).not.toHaveBeenCalled()
    })

    it('never asks about a reprocessor', async ({ server, msw }) => {
      holdsRegistration({
        wasteProcessingType: 'reprocessor',
        reprocessingType: 'input',
        site: { address: { fullAddress: '1 Mill Lane, Leeds, LS1 1AA' } }
      })
      const requests = answersIncompleteLoadsCheck(msw, {
        hasIncompleteLoads: true
      })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(requests).toStrictEqual([])
      expect(incompleteLoadsLink(mainOf(result))).toBeNull()
    })
  })

  describe('session validation', () => {
    it('should redirect to logged-out when not authenticated', async ({
      server
    }) => {
      const { statusCode, headers } = await server.inject({
        method: 'GET',
        url
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe('/logged-out')
    })
  })

  describe('registration validation', () => {
    const unknownRegistration = `/organisations/${organisationNumber}/registrations/R26ER9999999999PL/2027/summary-logs/upload`

    it('should return 404 when registration not found for organisation', async ({
      server
    }) => {
      mockFetchRegistration.mockRejectedValueOnce(
        Boom.notFound('Registration not found')
      )

      const { statusCode } = await server.inject({
        method: 'GET',
        url: unknownRegistration,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.notFound)
    })

    it('should not call initiateSummaryLogUpload when registration not found', async ({
      server
    }) => {
      mockFetchRegistration.mockRejectedValueOnce(
        Boom.notFound('Registration not found')
      )

      await server.inject({
        method: 'GET',
        url: unknownRegistration,
        auth: mockAuth
      })

      expect(initiateSummaryLogUpload).not.toHaveBeenCalled()
    })
  })
})
