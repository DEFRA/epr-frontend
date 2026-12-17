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
import { uploadsClosedRefusal } from '#server/common/test-helpers/summary-log-upload-window.js'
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
import { delay, HttpResponse } from 'msw'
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

  describe('once the upload window has closed', () => {
    it.for(kinds)(
      'shows the closed page for a $kind upload, linking home',
      async ({ homepage }, { server }) => {
        vi.mocked(initiateSummaryLogUpload).mockRejectedValueOnce(
          uploadsClosedRefusal()
        )

        const { statusCode, result } = await server.inject({
          method: 'GET',
          url: `${homepage}/summary-logs/upload`,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const main = getByRole(new JSDOM(result).window.document.body, 'main')

        expect(
          getByRole(main, 'heading', { level: 1 }).textContent.trim()
        ).toBe('You can no longer upload a 2027 summary log')
        expect(
          getByText(
            main,
            'The 2027 upload window has closed. You can no longer record packaging waste or adjust data for 2027.'
          )
        ).toBeDefined()
        expect(
          getByRole(main, 'link', { name: 'Return to home' }).getAttribute(
            'href'
          )
        ).toBe(homepage)
      }
    )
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
    const backendUrl = config.get('eprBackendUrl')

    const streams = [
      {
        kind: 'registered-only',
        homepage: registeredOnlyHomepage,
        check: `${backendUrl}${registrationPath}/incomplete-loads/2026`,
        download: `${registrationPath}/incomplete-loads/2026/records.csv`
      },
      {
        kind: 'accredited',
        homepage: accreditedHomepage,
        check: `${backendUrl}${registrationPath}/accreditations/2026/incomplete-loads`,
        download: `${registrationPath}/accreditations/2026/incomplete-loads/records.csv`
      }
    ]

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
    const downloadLink = (main) =>
      queryByRole(main, 'link', {
        name: 'Download your incomplete loads from 2026 (CSV)'
      })

    const offer =
      "Download your incomplete loads from 2026 (CSV) to help you see which row IDs you'll need to add into your 2027 summary log's 'Previous year Row ID' column."

    it.for(streams)(
      'asks the backend about the $kind stream for the year before, as JSON:API',
      async ({ homepage, check }, { server, msw }) => {
        const requests = answersIncompleteLoadsCheck(msw)

        await server.inject({
          method: 'GET',
          url: `${homepage}/summary-logs/upload`,
          auth: mockAuth
        })

        expect(requests).toStrictEqual([
          { url: check, accept: 'application/vnd.api+json' }
        ])
      }
    )

    it('asks for a regulator too, leaving the backend to decide', async ({
      server,
      msw
    }) => {
      const requests = answersIncompleteLoadsCheck(msw)

      await server.inject({ method: 'GET', url, auth: regulatorAuth })

      expect(requests).toHaveLength(1)
    })

    it.for(streams)(
      'links to the download on the $kind page when the loads are available',
      async ({ homepage, download }, { server, msw }) => {
        answersIncompleteLoadsCheck(msw, { status: 'available' })

        const { result } = await server.inject({
          method: 'GET',
          url: `${homepage}/summary-logs/upload`,
          auth: mockAuth
        })

        const main = mainOf(result)

        expect(
          downloadLink(main)
            ?.closest('p')
            ?.textContent?.replaceAll(/\s+/g, ' ')
            .trim()
        ).toBe(offer)
        expect(downloadLink(main)?.getAttribute('href')).toBe(download)
      }
    )

    it('offers the download below the upload form', async ({ server, msw }) => {
      answersIncompleteLoadsCheck(msw, { status: 'available' })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const main = mainOf(result)
      const form = /** @type {InstanceType<DOMWindow['Node']>} */ (
        main.querySelector('form')
      )
      const link = /** @type {InstanceType<DOMWindow['Node']>} */ (
        downloadLink(main)
      )

      expect(
        form.compareDocumentPosition(link) & form.DOCUMENT_POSITION_FOLLOWING
      ).toBe(form.DOCUMENT_POSITION_FOLLOWING)
    })

    // A `download` link saves an error page as a file rather than showing it.
    it('navigates to the download, leaving its name to the backend', async ({
      server,
      msw
    }) => {
      answersIncompleteLoadsCheck(msw, { status: 'available' })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(downloadLink(mainOf(result))?.hasAttribute('download')).toBe(false)
    })

    it.for([
      'notAnExporter',
      'notLinkable',
      'noAccreditation',
      'noSubmittedSummaryLog',
      'aStatusFromTheFuture'
    ])(
      'shows no section when the check answers %s',
      async (status, { server, msw }) => {
        answersIncompleteLoadsCheck(msw, { status })

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const main = mainOf(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect(downloadLink(main)).toBeNull()
        expect(main.textContent).not.toContain('Previous year Row ID')
        expect(server.loggerMocks.warn).not.toHaveBeenCalled()
      }
    )

    it.for([
      {
        description: 'a JSON:API not found',
        answer: () =>
          HttpResponse.json(
            {
              errors: [{ status: '404', code: 'not-found', title: 'Not Found' }]
            },
            {
              status: statusCodes.notFound,
              headers: { 'content-type': 'application/vnd.api+json' }
            }
          )
      },
      {
        description: 'a server error',
        answer: () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      },
      {
        description: 'a body that is not a check',
        answer: () =>
          HttpResponse.json(
            { data: {} },
            { headers: { 'content-type': 'application/vnd.api+json' } }
          )
      },
      {
        description: 'another kind of resource',
        answer: () =>
          HttpResponse.json(
            {
              data: {
                type: 'somethingElse',
                id: 'x',
                attributes: { status: 'available' }
              }
            },
            { headers: { 'content-type': 'application/vnd.api+json' } }
          )
      }
    ])(
      'shows the upload page without the section, logging a warning, for $description',
      async ({ answer }, { server, msw }) => {
        answersIncompleteLoadsCheck(msw, { answer })
        config.set('incompleteLoadsCheckTimeout', 10)

        try {
          const { result, statusCode } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const main = mainOf(result)

          expect(statusCode).toBe(statusCodes.ok)
          expect(getByLabelText(main, 'Choose XLSX file')).toBeDefined()
          expect(downloadLink(main)).toBeNull()
          expect(server.loggerMocks.warn).toHaveBeenCalledWith(
            expect.objectContaining({
              message: 'Failed to check for incomplete loads',
              err: expect.any(Error),
              event: {
                category: 'upload',
                action: 'incomplete-loads-check-failed',
                reference: `organisationNumber=${organisationNumber}, registrationNumber=${registrationNumber}, year=2026, accredited=false`
              }
            })
          )
        } finally {
          config.reset('incompleteLoadsCheckTimeout')
        }
      }
    )

    it('waits the configured amount of time for the check', async ({
      server,
      msw
    }) => {
      answersIncompleteLoadsCheck(msw, {
        status: 'available',
        answeredAfter: 200
      })
      config.set('incompleteLoadsCheckTimeout', 1000)

      try {
        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(downloadLink(mainOf(result))).not.toBeNull()
      } finally {
        config.reset('incompleteLoadsCheckTimeout')
      }
    })

    it('logs a distinct action when the check times out', async ({
      server,
      msw
    }) => {
      answersIncompleteLoadsCheck(msw, {
        answer: async () => {
          await delay('infinite')
          return HttpResponse.json({})
        }
      })
      config.set('incompleteLoadsCheckTimeout', 10)

      try {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(downloadLink(mainOf(result))).toBeNull()
        expect(server.loggerMocks.warn).toHaveBeenCalledWith(
          expect.objectContaining({
            message: 'Failed to check for incomplete loads',
            err: expect.any(Error),
            event: {
              category: 'upload',
              action: 'incomplete-loads-check-timed-out',
              reference: `organisationNumber=${organisationNumber}, registrationNumber=${registrationNumber}, year=2026, accredited=false`
            }
          })
        )
      } finally {
        config.reset('incompleteLoadsCheckTimeout')
      }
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
