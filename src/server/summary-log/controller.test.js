import { config } from '#config/config.js'
import {
  isRegisteredOnlyProcessingType,
  PROCESSING_TYPES
} from '#domain/summary-logs/meta-fields.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { fetchRegistrationWithAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { submitSummaryLog } from '#server/common/helpers/summary-log/submit-summary-log.js'
import { fetchSummaryLogStatus } from '#server/common/helpers/upload/fetch-summary-log-status.js'
import { initiateSummaryLogUpload } from '#server/common/helpers/upload/initiate-summary-log-upload.js'
import { fetchOrganisationWasteBalances } from '#server/common/helpers/waste-balance/fetch-organisation-waste-balances.js'
import { toYear } from '#server/common/helpers/year.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import {
  buildAccreditationView,
  buildRegistrationView,
  buildRegistrationWithAccreditation
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import { uploadsClosedRefusal } from '#server/common/test-helpers/summary-log-upload-window.js'
import { extractCookieValues } from '#server/common/test-helpers/cookie-helper.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { it } from '#vite/fixtures/server.js'
import Boom from '@hapi/boom'
import {
  getAllByRole,
  getAllByText,
  getByRole,
  getByTestId,
  getByText,
  queryAllByRole,
  queryAllByText,
  queryByRole,
  queryByText
} from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, vi } from 'vitest'

import { CADENCE } from '#server/reports/constants.js'
import { summaryLogStatuses } from '../common/constants/statuses.js'

/**
 * @import { ProcessingType } from '#domain/summary-logs/meta-fields.js'
 * @import { WasteRecordType } from '#domain/waste-records/model.js'
 * @import { LedgerAccreditation, LoadRow, PeriodStatusByChange, SummaryLogStatusResponse, ValidationFailure } from './types.js'
 */

const mockUploadUrl = 'https://storage.example.com/upload?signature=abc123'

vi.mock(
  import('#server/common/helpers/upload/fetch-summary-log-status.js'),
  () => ({
    fetchSummaryLogStatus: vi.fn().mockResolvedValue({
      status: 'preprocessing'
    })
  })
)

vi.mock(
  import('#server/common/helpers/upload/initiate-summary-log-upload.js'),
  () => ({
    initiateSummaryLogUpload: vi.fn().mockResolvedValue({
      uploadUrl: 'https://storage.example.com/upload?signature=abc123',
      uploadId: 'new-upload-id-123'
    })
  })
)

vi.mock(
  import('#server/common/helpers/summary-log/submit-summary-log.js'),
  () => ({
    submitSummaryLog: vi.fn()
  })
)

vi.mock(
  import('#server/common/helpers/organisations/fetch-registration-with-accreditation.js'),
  () => ({
    fetchRegistrationWithAccreditation: vi.fn()
  })
)

vi.mock(
  import('#server/common/helpers/waste-balance/fetch-organisation-waste-balances.js'),
  () => ({
    fetchOrganisationWasteBalances: vi.fn()
  })
)

const mockFetchSummaryLogStatus = vi.mocked(fetchSummaryLogStatus, {
  partial: true,
  deep: true
})
const mockInitiateSummaryLogUpload = vi.mocked(initiateSummaryLogUpload, {
  partial: true,
  deep: true
})
const mockSubmitSummaryLog = vi.mocked(submitSummaryLog, {
  partial: true,
  deep: true
})
const mockFetchRegistrationWithAccreditation = vi.mocked(
  fetchRegistrationWithAccreditation
)
const mockFetchOrganisationWasteBalances = vi.mocked(
  fetchOrganisationWasteBalances
)

const accredited2026 = buildRegistrationWithAccreditation()
const registeredOnly = buildRegistrationWithAccreditation({
  registration: buildRegistrationView({ accreditations: {} })
})
const { accreditationNumber: accreditationNumber2026 } =
  accredited2026.accreditation
const accreditationNumber2027 = toAccreditationNumber('A27EN0000000001PL')
const accreditation2027 = buildAccreditationView({
  accreditationNumber: accreditationNumber2027
})
const accredited2027 = buildRegistrationWithAccreditation({
  registration: buildRegistrationView({
    accreditations: {
      2026: buildAccreditationView(),
      2027: accreditation2027
    }
  }),
  accreditation: accreditation2027
})

/**
 * @param {{ year?: number | string }} keys
 */
const accreditedByYear = async ({ year }) =>
  year === 2027 ? accredited2027 : accredited2026

const balancesForBothYears = () => ({
  [accreditationNumber2026]: { amount: 2026, availableAmount: 2026 },
  [accreditationNumber2027]: { amount: 2027, availableAmount: 2027 }
})

const accreditedLedger = /** @type {const} */ ({
  kind: 'accredited',
  accreditationNumber: accreditationNumber2027
})
const registeredOnlyLedger = /** @type {const} */ ({ kind: 'registeredOnly' })
// Off-contract on purpose: the status read keeps a value failing its schema.
const unknownLedger = /** @type {LedgerAccreditation} */ (
  /** @type {unknown} */ ({ kind: 'other' })
)

const failedStatus = (fields) => ({
  year: 2026,
  ledgerAccreditation: registeredOnlyLedger,
  ...fields
})

const mockAuth = buildMockAuth({
  backendToken: toBackendToken('test-id-token')
})

const enablesClientSidePolling = () =>
  expect.stringContaining('meta http-equiv="refresh"')

describe('#summaryLogUploadProgressController', () => {
  const organisationNumber = '500118'
  const registrationNumber = 'R26ER5001180041PL'
  const summaryLogId = '789'
  const baseUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs`
  const summaryLogBaseUrl = `${baseUrl}/${summaryLogId}`
  const url = summaryLogBaseUrl

  beforeEach(() => {
    mockFetchSummaryLogStatus.mockReset().mockResolvedValue({
      status: 'preprocessing'
    })

    mockInitiateSummaryLogUpload.mockReset().mockResolvedValue({
      uploadUrl: mockUploadUrl,
      uploadId: 'new-upload-id-123'
    })

    mockSubmitSummaryLog.mockReset()

    mockFetchRegistrationWithAccreditation
      .mockReset()
      .mockResolvedValue(registeredOnly)
    mockFetchOrganisationWasteBalances.mockReset()
  })

  it('should provide expected response', async ({ server }) => {
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })

    expect(fetchSummaryLogStatus).toHaveBeenCalledWith(
      { organisationNumber, registrationNumber },
      summaryLogId,
      { backendToken: 'test-id-token' }
    )
    expect(result).toStrictEqual(expect.stringContaining('Summary log |'))
    expect(statusCode).toBe(statusCodes.ok)
  })

  describe('processing states', () => {
    it('status: preprocessing - should show processing message and poll', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.preprocessing
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const pageBody = getByTestId(body, 'app-page-body')

      /* eslint-disable vitest/max-expects */
      expect(
        getByRole(pageBody, 'heading', {
          level: 1,
          name: 'Your summary log is being checked'
        })
      ).toBeDefined()
      const paragraphs = getAllByRole(pageBody, 'paragraph')
      expect(paragraphs[0].textContent?.trim()).toBe(
        'The file is being checked for:'
      )
      expect(
        getAllByRole(pageBody, 'listitem').map((li) => li.textContent?.trim())
      ).toStrictEqual([
        'errors',
        'new data',
        'changes to previously uploaded data'
      ])
      expect(paragraphs[1].textContent?.trim()).toBe(
        'This may take a few minutes.'
      )
      expect(paragraphs[2].textContent?.trim()).toBe(
        'Keep this page open and do not refresh it.'
      )
      expect(result).toStrictEqual(enablesClientSidePolling())
      expect(statusCode).toBe(statusCodes.ok)
      /* eslint-enable vitest/max-expects */
    })

    it('status: validating - should show processing message and poll', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validating
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toStrictEqual(
        expect.stringContaining('Your summary log is being checked')
      )
      expect(result).toStrictEqual(enablesClientSidePolling())
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: submitting - should show submitting message and poll', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submitting
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toStrictEqual(
        expect.stringContaining('Your waste records are being updated')
      )
      expect(result).toStrictEqual(
        expect.stringContaining('This may take a few minutes.')
      )
      expect(result).toStrictEqual(
        expect.stringContaining('Keep this page open and do not refresh it.')
      )
      expect(result).toStrictEqual(enablesClientSidePolling())
      expect(statusCode).toBe(statusCodes.ok)
    })
  })

  describe('terminal states', () => {
    const ZERO_CHANGE = {
      balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
      nonBalanceAffecting: { count: 0, rows: [] }
    }
    const emptyPeriod = () => ({ added: ZERO_CHANGE, adjusted: ZERO_CHANGE })

    const closedAdjustmentRows = () => ({
      added: ZERO_CHANGE,
      adjusted: {
        balanceAffecting: { count: 2, tonnageDelta: -4, rows: [] },
        nonBalanceAffecting: { count: 0, rows: [] }
      }
    })

    const submittedWithClosedAdjustment = () => ({
      status: summaryLogStatuses.submitted,
      processingType: PROCESSING_TYPES.EXPORTER,
      year: 2026,
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: closedAdjustmentRows(),
        periodsRequiringResubmission: [
          { year: toYear(2025), cadence: CADENCE.MONTHLY, period: 1 }
        ]
      }
    })

    const getMain = async (server) => {
      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })
      const { body } = new JSDOM(result).window.document
      return getByRole(body, 'main')
    }

    it('status: submitted - should show success page and stop polling', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submitted,
        processingType: 'EXPORTER',
        year: 2026,
        accreditationNumber: 'ACC-2025-001'
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toStrictEqual(
        expect.stringContaining('Summary log uploaded')
      )
      expect(result).toStrictEqual(
        expect.stringContaining(
          'You can upload an updated summary log whenever you need to provide new data.'
        )
      )
      expect(result).toStrictEqual(expect.stringContaining('Return to home'))

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toStrictEqual(enablesClientSidePolling())
    })

    it("status: submitted - should show the summary log's year in the heading", async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submitted,
        processingType: 'EXPORTER',
        year: 2027
      })

      const main = await getMain(server)

      expect(getByRole(main, 'heading', { level: 1 }).textContent?.trim()).toBe(
        'Summary log uploaded (2027)'
      )
    })

    it("status: submitted - should link to the home page for the summary log's year", async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submitted,
        processingType: 'EXPORTER',
        year: 2027
      })

      const main = await getMain(server)

      expect(
        getByRole(main, 'link', { name: 'Return to home' }).getAttribute('href')
      ).toBe(`/organisations/${organisationNumber}/2027`)
    })

    it("status: submitted - should title the page with the summary log's year", async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submitted,
        processingType: 'EXPORTER',
        year: 2027
      })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(new JSDOM(result).window.document.title).toMatch(
        /^Summary log uploaded \(2027\) \|/
      )
    })

    it.for([summaryLogStatuses.submitted, summaryLogStatuses.validated])(
      'status: %s - fails for a summary log without a year',
      async (status, { server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status,
          ledgerAccreditation: accreditedLedger,
          processingType: 'EXPORTER',
          loadsByReportingPeriod: {
            openPeriodLoads: emptyPeriod(),
            closedPeriodLoads: emptyPeriod()
          }
        })

        const { statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
      }
    )

    it('status: submitted - fails for a summary log without a processing type', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submitted,
        year: 2026
      })

      const { statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    it.for([summaryLogStatuses.submitted, summaryLogStatuses.validated])(
      'status: %s - reads neither the registration nor a balance for a registered-only summary log, even once the registration is accredited',
      async (status, { server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status,
          year: 2026,
          ledgerAccreditation: registeredOnlyLedger,
          processingType: 'REPROCESSOR_REGISTERED_ONLY',
          loadsByReportingPeriod: {
            openPeriodLoads: emptyPeriod(),
            closedPeriodLoads: emptyPeriod()
          }
        })
        mockFetchRegistrationWithAccreditation.mockResolvedValue(accredited2026)
        mockFetchOrganisationWasteBalances.mockResolvedValue(
          balancesForBothYears()
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(fetchRegistrationWithAccreditation).not.toHaveBeenCalled()
        expect(fetchOrganisationWasteBalances).not.toHaveBeenCalled()
        expect(result).not.toContain('2,026.00')
      }
    )

    describe('waste balance', () => {
      it("status: submitted - shows the balance of the summary log's accreditation", async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2027
        })
        mockFetchRegistrationWithAccreditation.mockImplementation(
          accreditedByYear
        )
        mockFetchOrganisationWasteBalances.mockResolvedValueOnce(
          balancesForBothYears()
        )

        const main = await getMain(server)

        expect(fetchOrganisationWasteBalances).toHaveBeenCalledWith(
          accredited2026.organisation.organisationNumber,
          2027,
          'test-id-token'
        )
        expect(main.textContent).toContain('2,027.00 tonnes')
      })

      it("status: submitted - reads the registration's accreditation for the summary log's year", async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          accreditationNumber: 'ACC-2025-001'
        })

        mockFetchRegistrationWithAccreditation.mockResolvedValueOnce(
          accredited2026
        )

        mockFetchOrganisationWasteBalances.mockResolvedValueOnce({
          [accreditationNumber2026]: {
            amount: 1000,
            availableAmount: 1234.56
          }
        })

        const { statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(fetchRegistrationWithAccreditation).toHaveBeenCalledWith(
          { organisationNumber, registrationNumber, year: 2026 },
          'test-id-token'
        )
        expect(fetchOrganisationWasteBalances).toHaveBeenCalledWith(
          accredited2026.organisation.organisationNumber,
          2026,
          'test-id-token'
        )
      })

      it.for([
        { label: 'a balance', availableAmount: 1234.56, expected: '1,234.56' },
        { label: 'a zero balance', availableAmount: 0, expected: '0.00' }
      ])(
        'status: submitted - should display $label in the confirmation panel',
        async ({ availableAmount, expected }, { server }) => {
          mockFetchSummaryLogStatus.mockResolvedValueOnce({
            status: summaryLogStatuses.submitted,
            processingType: 'EXPORTER',
            year: 2026,
            accreditationNumber: 'ACC-2025-001'
          })

          mockFetchRegistrationWithAccreditation.mockResolvedValueOnce(
            accredited2026
          )

          mockFetchOrganisationWasteBalances.mockResolvedValueOnce({
            [accreditationNumber2026]: {
              amount: 1000,
              availableAmount
            }
          })

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const { body } = new JSDOM(result).window.document
          const panelBody = body.querySelector(
            '.govuk-panel--confirmation .govuk-panel__body'
          )

          expect(panelBody).not.toBeNull()
          expect(panelBody?.textContent).toContain(
            'Your updated waste balance is'
          )
          expect(panelBody?.textContent).toContain(expected)
          expect(panelBody?.textContent).toContain('tonnes')
        }
      )

      it('status: submitted - should not display waste balance section when balance unavailable', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          accreditationNumber: 'ACC-2025-001'
        })

        mockFetchRegistrationWithAccreditation.mockResolvedValueOnce(
          registeredOnly
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const { body } = new JSDOM(result).window.document

        expect(statusCode).toBe(statusCodes.ok)
        expect(body.querySelector('.govuk-panel--confirmation')).not.toBeNull()
        expect(body.querySelector('.govuk-panel__body')).toBeNull()
        expect(result).not.toContain('Your updated waste balance')
      })

      it('status: submitted - should not display waste balance when balance not found', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          accreditationNumber: 'ACC-2025-001'
        })

        mockFetchRegistrationWithAccreditation.mockResolvedValueOnce(
          accredited2026
        )

        mockFetchOrganisationWasteBalances.mockResolvedValueOnce({})

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toContain('Your updated waste balance')
      })

      it('status: submitted - shows the page without the balance when the backend fails to serve it', async ({
        server
      }) => {
        const fetchError = Boom.badGateway('Waste balance service unavailable')

        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          accreditationNumber: 'ACC-2025-001'
        })

        mockFetchRegistrationWithAccreditation.mockResolvedValueOnce(
          accredited2026
        )

        mockFetchOrganisationWasteBalances.mockRejectedValueOnce(fetchError)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('Summary log uploaded')
        expect(result).not.toContain('Your updated waste balance')

        expect(server.loggerMocks.error).toHaveBeenCalledWith(
          expect.objectContaining({
            message: 'Failed to fetch waste balance',
            err: fetchError
          })
        )
      })

      it('status: submitted - should propagate 404 when registration not found', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          accreditationNumber: 'ACC-2025-001'
        })

        mockFetchRegistrationWithAccreditation.mockRejectedValueOnce(
          Boom.notFound('Registration not found')
        )

        const { statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.notFound)
      })
    })

    describe('closed-period adjustments "Further action needed" section', () => {
      it('shows the section and a "Go to reports" link to the summary log\'s year when a closed period changed', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          ...submittedWithClosedAdjustment(),
          year: 2025
        })

        const main = await getMain(server)
        const reportsButton = queryByRole(main, 'button', {
          name: 'Go to reports'
        })

        expect(
          queryByRole(main, 'heading', { name: 'Further action needed' })
        ).not.toBeNull()
        expect(reportsButton).not.toBeNull()
        expect(reportsButton?.getAttribute('href')).toBe(
          `/organisations/${organisationNumber}/registrations/${registrationNumber}/reports/2025`
        )
      })

      it('hides the section when no closed period changed', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          loadsByReportingPeriod: {
            openPeriodLoads: {
              added: {
                balanceAffecting: { count: 1, tonnageDelta: 2, rows: [] },
                nonBalanceAffecting: { count: 0, rows: [] }
              },
              adjusted: ZERO_CHANGE
            },
            closedPeriodLoads: emptyPeriod()
          }
        })

        const main = await getMain(server)

        expect(
          queryByRole(main, 'heading', { name: 'Further action needed' })
        ).toBeNull()
        expect(
          queryByRole(main, 'button', { name: 'Go to reports' })
        ).toBeNull()
      })

      it('hides the section when a closed period changed but no figures require resubmission', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          loadsByReportingPeriod: {
            openPeriodLoads: emptyPeriod(),
            closedPeriodLoads: closedAdjustmentRows(),
            periodsRequiringResubmission: []
          }
        })

        const main = await getMain(server)

        expect(
          queryByRole(main, 'heading', { name: 'Further action needed' })
        ).toBeNull()
        expect(
          queryByRole(main, 'button', { name: 'Go to reports' })
        ).toBeNull()
      })

      it('shows the section from closed-period counts when the backend omits periodsRequiringResubmission', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.submitted,
          processingType: 'EXPORTER',
          year: 2026,
          loadsByReportingPeriod: {
            openPeriodLoads: emptyPeriod(),
            closedPeriodLoads: closedAdjustmentRows()
          }
        })

        const main = await getMain(server)

        expect(
          queryByRole(main, 'heading', { name: 'Further action needed' })
        ).not.toBeNull()
        expect(
          queryByRole(main, 'button', { name: 'Go to reports' })
        ).not.toBeNull()
      })
    })

    describe('satisfaction survey', () => {
      const surveyUrl = 'https://survey.example/summary-log'
      const surveyTitle = 'Help us improve this service'
      const surveyText = 'Give us your feedback (opens in a new tab)'

      const liveSurvey = () => {
        config.set('satisfactionSurvey.isEnabled', true)
        config.set('satisfactionSurvey.summaryLogUrl', surveyUrl)
      }

      afterEach(() => {
        config.reset('satisfactionSurvey.isEnabled')
        config.reset('satisfactionSurvey.summaryLogUrl')
      })

      const submittedWithoutClosedAdjustment = () => ({
        status: summaryLogStatuses.submitted,
        processingType: PROCESSING_TYPES.EXPORTER,
        year: 2026
      })

      const getBody = async (server) => {
        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        return new JSDOM(result, { url: 'http://localhost' }).window.document
          .body
      }

      it('asks nothing while the surveys are switched off', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          submittedWithoutClosedAdjustment()
        )

        const body = await getBody(server)

        expect(queryByText(body, surveyTitle)).toBeNull()
      })

      it.for([
        {
          description: 'an open period',
          summaryLogStatus: submittedWithoutClosedAdjustment
        },
        {
          description: 'a closed period needing further action',
          summaryLogStatus: submittedWithClosedAdjustment
        }
      ])(
        'asks below the page content after $description, leaving the links the user must act on alone',
        async ({ summaryLogStatus }, { server }) => {
          liveSurvey()
          mockFetchSummaryLogStatus.mockResolvedValueOnce(summaryLogStatus())

          const body = await getBody(server)
          const main = getByRole(body, 'main')

          expect(getByText(body, surveyTitle)).toBeDefined()
          expect(queryByText(main, surveyTitle)).toBeNull()
          expect(
            getAllByRole(main, 'link').map((link) => link.textContent?.trim())
          ).toStrictEqual(['Return to home'])
        }
      )

      it('sends the user to the summary log survey, not one from another journey', async ({
        server
      }) => {
        liveSurvey()
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          submittedWithoutClosedAdjustment()
        )

        const body = await getBody(server)

        expect(
          getByRole(body, 'link', { name: surveyText }).getAttribute('href')
        ).toBe(surveyUrl)
      })
    })

    it('status: submitting with freshData from POST - should use freshData and not call backend', async ({
      server
    }) => {
      const submitUrl = `${url}/submit`

      mockSubmitSummaryLog.mockResolvedValueOnce({ status: 'submitting' })

      const { cookie, crumb } = await getCsrfToken(server, url, {
        auth: mockAuth
      })

      const postResponse = await server.inject({
        method: 'POST',
        url: submitUrl,
        headers: { cookie },
        payload: { crumb },
        auth: mockAuth
      })

      expect(postResponse.statusCode).toBe(statusCodes.found)

      const cookieHeader = extractCookieValues(
        postResponse.headers['set-cookie']
      ).join('; ')

      const initialCallCount = mockFetchSummaryLogStatus.mock.calls.length

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        headers: {
          cookie: cookieHeader
        },
        auth: mockAuth
      })

      expect(fetchSummaryLogStatus).toHaveBeenCalledTimes(initialCallCount)

      expect(result).toStrictEqual(
        expect.stringContaining('Your waste records are being updated')
      )
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: rejected with validation failure code - should show validation failures page', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.rejected,
          validation: {
            failures: [{ errorCode: 'FILE_VIRUS_DETECTED' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain('The selected file contains a virus')
    })

    describe('located cell errors (per-cell detail)', () => {
      const locatedFailure = {
        errorCode: 'MUST_BE_A_NUMBER',
        location: {
          sheet: 'Reprocessing',
          table: 'RECEIVED_LOADS_FOR_REPROCESSING',
          row: 8,
          rowId: '1003',
          column: 'D',
          header: 'NET_WEIGHT'
        },
        actual: 'abc'
      }

      const pageBody = (result) =>
        getByTestId(new JSDOM(result).window.document.body, 'app-page-body')

      const dataRows = (table) =>
        getAllByRole(getAllByRole(table, 'rowgroup')[1], 'row')

      const rowCells = (row) =>
        getAllByRole(row, 'cell').map((cell) => cell.textContent?.trim())

      it('should render a per-cell detail row instead of a collapsed category message', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: { failures: [locatedFailure] }
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const table = getByRole(pageBody(result), 'table')
        const cells = rowCells(dataRows(table)[0])

        expect(cells).toStrictEqual([
          '1003',
          'Loads received',
          'Net weight',
          'D8',
          'abc',
          'Must be a number'
        ])
      })

      it('should render all records in one flat table with a Section column, sorting ROW_ID within each section', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                {
                  errorCode: 'MUST_BE_A_NUMBER',
                  actual: 'x',
                  location: {
                    sheet: 'Reprocessing',
                    table: 'RECEIVED_LOADS_FOR_REPROCESSING',
                    row: 10,
                    rowId: '1003',
                    column: 'D',
                    header: 'NET_WEIGHT'
                  }
                },
                {
                  errorCode: 'MUST_BE_A_NUMBER',
                  actual: 'y',
                  location: {
                    sheet: 'Reprocessing',
                    table: 'RECEIVED_LOADS_FOR_REPROCESSING',
                    row: 8,
                    rowId: '1001',
                    column: 'D',
                    header: 'NET_WEIGHT'
                  }
                },
                {
                  errorCode: 'MUST_BE_A_VALID_DATE',
                  actual: 'z',
                  location: {
                    sheet: 'Reprocessing',
                    table: 'SENT_ON_LOADS_FOR_REPROCESSING',
                    row: 8,
                    rowId: '1001',
                    column: 'H',
                    header: 'DATE_OF_EXPORT'
                  }
                }
              ]
            }
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const scope = pageBody(result)
        const tables = getAllByRole(scope, 'table')
        const worksheetHeadings = queryAllByRole(scope, 'heading', {
          level: 2
        })
        const rows = dataRows(tables[0])
        const rowIdColumn = rows.map((row) => rowCells(row)[0])
        const sectionColumn = rows.map((row) => rowCells(row)[1])

        expect(tables).toHaveLength(1)
        expect(worksheetHeadings).toHaveLength(0)
        expect(rowIdColumn).toStrictEqual(['1001', '1003', '1001'])
        expect(sectionColumn).toStrictEqual([
          'Loads received',
          'Loads received',
          'Reprocessing'
        ])
      })

      it('should state how many errors were found', async ({ server }) => {
        const located = (rowId, column) => ({
          errorCode: 'MUST_BE_A_NUMBER',
          actual: 'x',
          location: {
            sheet: 'Received',
            table: 'RECEIVED_LOADS_FOR_REPROCESSING',
            row: 8,
            rowId,
            column,
            header: 'NET_WEIGHT'
          }
        })

        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                located('1001', 'D'),
                located('1002', 'E'),
                located('1003', 'F')
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(result).toContain('We found 3 errors in your summary log')
      })

      it('should fold the cap notice into the count line, showing the exact total, when counts are present', async ({
        server
      }) => {
        const failures = Array.from({ length: 100 }, (_, i) => ({
          errorCode: 'MUST_BE_A_NUMBER',
          actual: 'x',
          location: {
            sheet: 'Received',
            table: 'RECEIVED_LOADS_FOR_REPROCESSING',
            row: i + 4,
            rowId: String(1000 + i),
            column: 'D',
            header: 'NET_WEIGHT'
          }
        }))

        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures,
              counts: { fatal: 150, error: 0, warning: 0, total: 150 }
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')

        expect(result).toContain(
          'We found 150 errors in your summary log, but can only display 50 of them at the moment'
        )
        expect(dataRows(table)).toHaveLength(50)
      })

      it('should not show a cap notice below the 50 limit', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: { failures: [locatedFailure] }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(result).not.toContain('can only display')
      })

      it('should show "(empty)" when the failing cell has no value', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                {
                  errorCode: 'FIELD_REQUIRED',
                  location: {
                    sheet: 'Reprocessing',
                    table: 'RECEIVED_LOADS_FOR_REPROCESSING',
                    row: 8,
                    rowId: '1001',
                    column: 'C',
                    header: 'EWC_CODE'
                  }
                }
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')
        const [, , , , valueCell] = rowCells(dataRows(table)[0])

        expect(valueCell).toBe('(empty)')
      })

      it('should render located errors as a table while keeping meta-level category messages', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [locatedFailure, { errorCode: 'REGISTRATION_MISMATCH' }]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const tables = getAllByRole(pageBody(result), 'table')

        expect(tables).toHaveLength(1)
        expect(result).toContain('Registration number on summary log')
      })

      it.for([
        ['MUST_BE_A_NUMBER', 'GROSS_WEIGHT', 'Must be a number'],
        ['MUST_BE_AT_MOST_1000', 'GROSS_WEIGHT', 'Must be 1,000 or less'],
        ['MUST_BE_AT_LEAST_ZERO', 'TARE_WEIGHT', 'Must be 0 or more'],
        ['MUST_BE_GREATER_THAN_ZERO', 'PALLET_WEIGHT', 'Must be more than 0'],
        [
          'MUST_BE_LESS_THAN_1',
          'RECYCLABLE_PROPORTION_PERCENTAGE',
          'Must be less than 1'
        ],
        [
          'MUST_BE_AT_MOST_1',
          'UK_PACKAGING_WEIGHT_PERCENTAGE',
          'Must be 1 or less'
        ],
        [
          'MUST_BE_A_VALID_DATE',
          'DATE_OF_EXPORT',
          'Must be a valid date in the format dd/mm/yyyy'
        ],
        ['MUST_BE_YES_OR_NO', 'BAILING_WIRE_PROTOCOL', 'Must be Yes or No'],
        [
          'MUST_BE_VALID_EWC_CODE',
          'EWC_CODE',
          'Select a value from the drop-down list'
        ],
        [
          'MUST_CONTAIN_ONLY_PERMITTED_CHARACTERS',
          'CONTAINER_NUMBER',
          'Contains characters that are not allowed'
        ],
        [
          'MUST_BE_AT_MOST_100_CHARS',
          'CUSTOMS_CODES',
          'Must be 100 characters or fewer'
        ],
        ['MUST_BE_3_DIGIT_ID', 'OSR_ID', 'Must be a 3-digit number'],
        [
          'NET_WEIGHT_CALCULATION_MISMATCH',
          'NET_WEIGHT',
          'Does not match the calculated value'
        ],
        ['MUST_BE_A_STRING', 'ADD_PRODUCT_WEIGHT', 'Must be Yes or No'],
        [
          'MUST_BE_A_STRING',
          'EWC_CODE',
          'Select a value from the drop-down list'
        ],
        ['FIELD_REQUIRED', 'GROSS_WEIGHT', 'Check this value']
      ])(
        'maps errorCode %s to its per-cell problem',
        async ([errorCode, header, expectedProblem], { server }) => {
          mockFetchSummaryLogStatus.mockResolvedValueOnce(
            failedStatus({
              status: summaryLogStatuses.invalid,
              validation: {
                failures: [
                  {
                    errorCode,
                    actual: 'x',
                    location: {
                      sheet: 'Received',
                      table: 'RECEIVED_LOADS_FOR_REPROCESSING',
                      row: 4,
                      rowId: '1001',
                      column: 'D',
                      header
                    }
                  }
                ]
              }
            })
          )

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const table = getByRole(pageBody(result), 'table')
          const cells = rowCells(dataRows(table)[0])
          const problem = cells.at(-1)

          expect(problem).toBe(expectedProblem)
        }
      )

      const generic = (year, loadYear) =>
        `Year cannot be later than ${year}. If it's a ${loadYear} load, record it in your ${loadYear} summary log instead.`
      const exported = (year, loadYear) =>
        `${generic(year, loadYear)} If it was received for export in ${year}, use the 'Previous year Row ID' to link your 2 summary logs.`

      it.for([
        [
          'Exported (sections 1, 2 and 3)',
          'RECEIVED_LOADS_FOR_EXPORT',
          'DATE_OF_EXPORT',
          '2028-01-03',
          '03/01/2028',
          exported(2027, 2028)
        ],
        [
          'Exported (sections 2 and 3)',
          'LOADS_EXPORTED',
          'DATE_OF_EXPORT',
          '2029-02-01',
          '01/02/2029',
          exported(2027, 2029)
        ],
        [
          'Sent on (sections 4 and 5)',
          'SENT_ON_LOADS',
          'DATE_LOAD_LEFT_SITE',
          '2028-01-03',
          '03/01/2028',
          generic(2027, 2028)
        ],
        [
          'Received',
          'RECEIVED_LOADS_FOR_REPROCESSING',
          'DATE_RECEIVED_FOR_REPROCESSING',
          '2028-03-15',
          '15/03/2028',
          generic(2027, 2028)
        ],
        [
          'Exported (sections 1, 2 and 3)',
          'RECEIVED_LOADS_FOR_EXPORT',
          'DATE_OF_EXPORT',
          '2028-01-03T00:00:00.000Z',
          '2028-01-03T00:00:00.000Z',
          'Check this value'
        ]
      ])(
        'should show a later-year date on %s (%s) with the problem for that tab',
        async (
          [sheet, table, header, actual, expectedValue, expectedProblem],
          { server }
        ) => {
          mockFetchSummaryLogStatus.mockResolvedValueOnce(
            failedStatus({
              status: summaryLogStatuses.invalid,
              validation: {
                failures: [
                  {
                    code: 'INVALID_DATE',
                    errorCode: 'DATE_AFTER_SUMMARY_LOG_YEAR',
                    actual,
                    expected: 2027,
                    location: {
                      sheet,
                      table,
                      row: 8,
                      rowId: '1001',
                      column: 'U',
                      header
                    }
                  }
                ]
              }
            })
          )

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const cellTable = getByRole(pageBody(result), 'table')
          const [, , , , value, problem] = rowCells(dataRows(cellTable)[0])

          expect(value).toBe(expectedValue)
          expect(problem).toBe(expectedProblem)
        }
      )

      it('should fall back to the generic problem when a later-year date has no summary log year', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                {
                  code: 'INVALID_DATE',
                  errorCode: 'DATE_AFTER_SUMMARY_LOG_YEAR',
                  actual: '2028-01-03',
                  location: {
                    sheet: 'Exported (sections 1, 2 and 3)',
                    table: 'RECEIVED_LOADS_FOR_EXPORT',
                    row: 8,
                    rowId: '1001',
                    column: 'U',
                    header: 'DATE_OF_EXPORT'
                  }
                }
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')
        const [, , , , , problem] = rowCells(dataRows(table)[0])

        expect(problem).toBe('Check this value')
      })

      const REPATRIATED_LOAD_PROBLEM =
        "Row 1000 in your 2026 summary log shows a repatriated load, so cannot be linked to your 2027 log. If you export this load again, add it as a new row in your 2027 log and enter the repatriation date in 'Date received for export'."

      const REGISTERED_ONLY_REPATRIATED_LOAD_PROBLEM =
        "Row 1000 in your 2026 summary log shows a repatriated load, so cannot be linked to your 2027 log. If you export this load again, add it as a new row in your 2027 log and enter the repatriation month in 'Month received for export' on the Received (section 1) tab."

      const REGISTERED_ONLY_LOCATION = {
        sheet: 'Exported (sections 2 and 3)',
        table: 'LOADS_EXPORTED'
      }

      const COMPLETE_ROW_PROBLEM =
        'Row 1000 in your 2026 summary log is complete, so cannot be linked to your 2027 log'

      /** @param {string} deadline */
      const missingDataProblem = (deadline) =>
        `Row 1000 in your 2026 summary log is missing data. You'll need to add it in your 2026 log by ${deadline}.`

      /** @param {string} deadline */
      const exportedWithoutDateProblem = (deadline) =>
        `Row 1000 in your 2026 summary log has a value in 'Tonnage of UK packaging waste exported' but no 'Date of export'. Add the date if it was exported in 2026, or remove the tonnage if it was exported in 2027. Do this by ${deadline}.`

      /** @type {[kind: string, link: Partial<Pick<ValidationFailure, 'previousYearRowId' | 'deadline' | 'expected'>>][]} */
      const unshowableMissingDataLinks = [
        ['without the deadline', { previousYearRowId: '1000' }],
        [
          'with the row it names as text',
          { previousYearRowId: 'abc', deadline: '2027-02-27' }
        ],
        [
          'with a deadline that is not a date',
          { previousYearRowId: '1000', deadline: '2027-02-27T00:00:00.000Z' }
        ],
        [
          'without the year',
          {
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            expected: undefined
          }
        ],
        [
          'with a year that is not whole',
          {
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            expected: 2026.5
          }
        ]
      ]

      /**
       * @type {Array<{
       *   name: string,
       *   failure: { header: string } & Record<string, unknown>,
       *   ledgerAccreditation?: LedgerAccreditation,
       *   location?: Record<string, string | number>,
       *   expected: string[]
       * }>}
       */
      const linkCases = [
        {
          name: 'a previous year row ID that names no 2026 row',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_NOT_FOUND',
            actual: 1888,
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          expected: [
            'Previous year Row ID',
            '1888',
            'Previous year Row ID (1888) not found in your 2026 summary log'
          ]
        },
        {
          name: 'a previous year row ID entered as text that names no 2026 row',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_NOT_FOUND',
            actual: '1888',
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          expected: [
            'Previous year Row ID',
            '1888',
            'Previous year Row ID (1888) not found in your 2026 summary log'
          ]
        },
        {
          name: 'a link to a complete 2026 row whose received date was left blank',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_RECEIVED_BY_OSR',
            actual: null,
            previousYearRowId: '1000',
            header: 'DATE_RECEIVED_BY_OSR'
          },
          expected: ['Date received by OSR', '(empty)', COMPLETE_ROW_PROBLEM]
        },
        {
          name: 'a link to a complete 2026 row with the received date entered',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_RECEIVED_BY_OSR',
            actual: '2027-01-05',
            previousYearRowId: '1000',
            header: 'DATE_RECEIVED_BY_OSR'
          },
          expected: ['Date received by OSR', '05/01/2027', COMPLETE_ROW_PROBLEM]
        },
        {
          name: 'a link to a repatriated 2026 row',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_REPATRIATED',
            actual: null,
            previousYearRowId: '1000',
            header: 'DATE_THE_REFUSED_STOPPED_WASTE_REPATRIATED'
          },
          expected: [
            'Date that the stopped or refused waste was repatriated',
            '(empty)',
            REPATRIATED_LOAD_PROBLEM
          ]
        },
        {
          name: 'a registered-only link to a 2026 load neither refused nor stopped, on the previous year Row ID entered',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_RECEIVED_BY_OSR',
            actual: 1000,
            previousYearRowId: '1000',
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          ledgerAccreditation: registeredOnlyLedger,
          location: REGISTERED_ONLY_LOCATION,
          expected: ['Previous year Row ID', '1000', COMPLETE_ROW_PROBLEM]
        },
        {
          name: 'a registered-only link to a repatriated 2026 load',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_REPATRIATED',
            actual: null,
            previousYearRowId: '1000',
            header: 'DATE_THE_REFUSED_STOPPED_WASTE_REPATRIATED'
          },
          ledgerAccreditation: registeredOnlyLedger,
          location: REGISTERED_ONLY_LOCATION,
          expected: [
            'Date that the stopped or refused waste was repatriated',
            '(empty)',
            REGISTERED_ONLY_REPATRIATED_LOAD_PROBLEM
          ]
        },
        {
          name: 'the registered-only repatriated message for a registered-only log, whatever the table',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_REPATRIATED',
            actual: null,
            previousYearRowId: '1000',
            header: 'DATE_THE_REFUSED_STOPPED_WASTE_REPATRIATED'
          },
          ledgerAccreditation: registeredOnlyLedger,
          expected: [
            'Date that the stopped or refused waste was repatriated',
            '(empty)',
            REGISTERED_ONLY_REPATRIATED_LOAD_PROBLEM
          ]
        },
        {
          name: 'a received date on a link to a refused 2026 row, while 2026 can be corrected',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_REFUSED',
            actual: '2027-01-06',
            previousYearRowId: '1000',
            header: 'DATE_RECEIVED_BY_OSR'
          },
          expected: [
            'Date received by OSR',
            '06/01/2027',
            "Row 1000 in your 2026 summary log shows a refused load. This is not possible if it's been received. Correct the data and upload again."
          ]
        },
        {
          name: 'a received date on a link to a refused 2026 row, once 2026 is closed',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_REFUSED_CLOSED',
            actual: '2027-01-06',
            previousYearRowId: '1000',
            header: 'DATE_RECEIVED_BY_OSR'
          },
          expected: [
            'Date received by OSR',
            '06/01/2027',
            "Row 1000 in your 2026 summary log shows a refused load. This is not possible if it's been received. As your 2026 log is now closed, if the waste was received, change your 'refused' answer in this row to 'no' and upload again."
          ]
        },
        {
          name: 'a previous year row ID that names no row, without the row ID',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_NOT_FOUND',
            actual: undefined,
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          expected: ['Previous year Row ID', '(empty)', 'Check this value']
        },
        ...[
          ['text', 'abc'],
          ['a fraction', 1.5]
        ].map(([kind, actual]) => ({
          name: `a previous year row ID that names no row, as ${kind}`,
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_NOT_FOUND',
            actual,
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          expected: ['Previous year Row ID', String(actual), 'Check this value']
        })),
        ...[
          ['blank', ' '],
          ['text', 'abc'],
          ['missing', undefined]
        ].map(([kind, previousYearRowId]) => ({
          name: `a link to a complete 2026 row with the row it names ${kind}`,
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_RECEIVED_BY_OSR',
            actual: null,
            previousYearRowId,
            header: 'DATE_RECEIVED_BY_OSR'
          },
          expected: ['Date received by OSR', '(empty)', 'Check this value']
        })),
        {
          name: 'a column a linked 2026 row leaves blank',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_DATA',
            actual: null,
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            header: 'EWC_CODE'
          },
          expected: [
            'EWC code',
            'No data entered in 2026',
            missingDataProblem('27 Feb 2027')
          ]
        },
        {
          name: 'a column a linked 2026 row leaves on its placeholder',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_DATA',
            actual: 'Choose option',
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            header: 'BASEL_EXPORT_CODE'
          },
          expected: [
            'Basel export code',
            'No data entered in 2026',
            missingDataProblem('27 Feb 2027')
          ]
        },
        {
          name: 'a registered-only link to a 2026 row missing data',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_DATA',
            actual: null,
            previousYearRowId: '1000',
            deadline: '2027-03-20',
            header: 'OSR_ID'
          },
          ledgerAccreditation: registeredOnlyLedger,
          location: REGISTERED_ONLY_LOCATION,
          expected: [
            'OSR ID',
            'No data entered in 2026',
            missingDataProblem('20 Mar 2027')
          ]
        },
        {
          name: 'a 2026 row exported without a date, linked from a 2027 row that gives the date',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_EXPORTED_WITHOUT_DATE',
            actual: '2027-01-14',
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            header: 'DATE_OF_EXPORT'
          },
          expected: [
            'Date of export',
            'No data entered in 2026',
            exportedWithoutDateProblem('27 Feb 2027')
          ]
        },
        {
          name: 'a 2026 row exported without a date, without the deadline',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_EXPORTED_WITHOUT_DATE',
            actual: '2027-01-14',
            previousYearRowId: '1000',
            header: 'DATE_OF_EXPORT'
          },
          expected: ['Date of export', 'No data entered', 'Check this value']
        },
        {
          name: 'a refusal on a linked 2027 row for a load the 2026 row has as exported, naming the month to resubmit',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_REFUSED_OR_STOPPED',
            actual: 'Yes',
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            affectedReport: { year: 2026, cadence: 'monthly', period: 12 },
            header: 'WAS_THE_WASTE_REFUSED'
          },
          expected: [
            'Was the waste refused',
            'Yes',
            'Answer Yes in row 1000 of your 2026 summary log, as it needs to link directly to the date of export. You may also need to resubmit a report for December 2026.'
          ]
        },
        {
          name: 'a registered-only stop on a linked 2027 row for a load the 2026 row has as exported, naming the quarter to resubmit',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_REFUSED_OR_STOPPED',
            actual: 'Yes',
            previousYearRowId: '1000',
            deadline: '2027-03-20',
            affectedReport: { year: 2026, cadence: 'quarterly', period: 4 },
            header: 'WAS_THE_WASTE_STOPPED'
          },
          ledgerAccreditation: registeredOnlyLedger,
          location: REGISTERED_ONLY_LOCATION,
          expected: [
            'Was the waste stopped',
            'Yes',
            'Answer Yes in row 1000 of your 2026 summary log, as it needs to link directly to the date of export. You may also need to resubmit a report for Quarter 4 2026.'
          ]
        },
        {
          name: 'a refusal on a linked 2027 row for a load the 2026 row has as exported, without a report to resubmit',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_REFUSED_OR_STOPPED',
            actual: 'Yes',
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            header: 'WAS_THE_WASTE_REFUSED'
          },
          expected: ['Was the waste refused', 'Yes', 'Check this value']
        },
        {
          name: 'a refusal on a linked 2027 row for a load the 2026 row has as exported, without the 2026 row',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_REFUSED_OR_STOPPED',
            actual: 'Yes',
            affectedReport: { year: 2026, cadence: 'monthly', period: 12 },
            header: 'WAS_THE_WASTE_REFUSED'
          },
          expected: ['Was the waste refused', 'Yes', 'Check this value']
        },
        ...unshowableMissingDataLinks.map(([kind, link]) => ({
          name: `a link to a 2026 row missing data, ${kind}`,
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_MISSING_DATA',
            actual: null,
            header: 'EWC_CODE',
            ...link
          },
          expected: ['EWC code', 'No data entered', 'Check this value']
        })),
        {
          name: 'a linked row value that differs from its 2026 row, with the correction deadline',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_VALUE_DIFFERS',
            actual: 'CONT-2027',
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            header: 'CONTAINER_NUMBER'
          },
          expected: [
            'Container number',
            'CONT-2027',
            "This data does not match your 2026 summary log entry. You'll need to change your 2026 entry by 27 Feb 2027."
          ]
        },
        {
          name: 'a linked row value that differs from its 2026 row, in a column with no value rule',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_VALUE_DIFFERS',
            actual: 'Global Recycling SA',
            previousYearRowId: '1000',
            deadline: '2027-02-27',
            header: 'OSR_NAME'
          },
          expected: [
            'OSR site name',
            'Global Recycling SA',
            "This data does not match your 2026 summary log entry. You'll need to change your 2026 entry by 27 Feb 2027."
          ]
        },
        {
          name: 'a registered-only linked row value that differs from its 2026 row, with the correction deadline it is given',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_VALUE_DIFFERS',
            actual: 'CONT-2027',
            previousYearRowId: '1000',
            deadline: '2027-03-20',
            header: 'CONTAINER_NUMBER'
          },
          ledgerAccreditation: registeredOnlyLedger,
          location: REGISTERED_ONLY_LOCATION,
          expected: [
            'Container number',
            'CONT-2027',
            "This data does not match your 2026 summary log entry. You'll need to change your 2026 entry by 20 Mar 2027."
          ]
        },
        ...[
          {
            kind: 'without the correction deadline',
            overrides: { deadline: undefined }
          },
          {
            kind: 'with a correction deadline that is not a calendar date',
            overrides: { deadline: '2027-02-27T00:00:00.000Z' }
          },
          {
            kind: 'without the year',
            overrides: { deadline: '2027-02-27', expected: undefined }
          }
        ].map(({ kind, overrides }) => ({
          name: `a linked row value that differs from its 2026 row, ${kind}`,
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_VALUE_DIFFERS',
            actual: 'CONT-2027',
            previousYearRowId: '1000',
            header: 'CONTAINER_NUMBER',
            ...overrides
          },
          expected: ['Container number', 'CONT-2027', 'Check this value']
        })),
        {
          name: 'a previous year row already linked to another row in this log',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_ALREADY_LINKED',
            actual: 1500,
            previousYearRowId: '1500',
            alreadyLinkedRowId: '1001',
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          location: { row: 13, rowId: '1002' },
          expected: [
            'Previous year Row ID',
            '1500',
            'Row 1500 in your 2026 summary log is already linked to row 1001 in this log. A row from 2026 can only link to one row in your 2027 log.'
          ]
        },
        ...[
          {
            kind: 'without the row it is linked to',
            overrides: { alreadyLinkedRowId: undefined }
          },
          {
            kind: 'without the year',
            overrides: { expected: undefined }
          },
          {
            kind: 'with a previous year row ID that is not a row ID',
            overrides: { previousYearRowId: '10a' }
          }
        ].map(({ kind, overrides }) => ({
          name: `a previous year row already linked, ${kind}`,
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_ALREADY_LINKED',
            actual: 1500,
            previousYearRowId: '1500',
            alreadyLinkedRowId: '1001',
            header: 'PREVIOUS_YEAR_ROW_ID',
            ...overrides
          },
          expected: ['Previous year Row ID', '1500', 'Check this value']
        })),
        {
          name: 'a previous year row ID that names no row, without the year',
          failure: {
            errorCode: 'PREVIOUS_YEAR_ROW_NOT_FOUND',
            actual: 1888,
            expected: undefined,
            header: 'PREVIOUS_YEAR_ROW_ID'
          },
          expected: ['Previous year Row ID', '1888', 'Check this value']
        }
      ]

      it.for(linkCases)(
        'should show $name',
        async (
          {
            failure: { header, ...failure },
            ledgerAccreditation = accreditedLedger,
            location,
            expected
          },
          { server }
        ) => {
          mockFetchSummaryLogStatus.mockResolvedValueOnce(
            failedStatus({
              status: summaryLogStatuses.invalid,
              year: 2027,
              ledgerAccreditation,
              validation: {
                failures: [
                  {
                    code: 'PREVIOUS_YEAR_LINK',
                    expected: 2026,
                    ...failure,
                    location: {
                      sheet: 'Exported (sections 1, 2 and 3)',
                      table: 'RECEIVED_LOADS_FOR_EXPORT',
                      row: 12,
                      rowId: '1001',
                      column: 'C',
                      header,
                      ...location
                    }
                  }
                ]
              }
            })
          )

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const cellTable = getByRole(pageBody(result), 'table')
          const [, , columnLabel, , value, problem] = rowCells(
            dataRows(cellTable)[0]
          )

          expect([columnLabel, value, problem]).toStrictEqual(expected)
        }
      )

      const earlierYear = (deadline) =>
        `Year cannot be earlier than 2027. You'll need to add it in your 2026 summary log by ${deadline}.`

      it.for([
        [
          'Exported (sections 1, 2 and 3)',
          'RECEIVED_LOADS_FOR_EXPORT',
          'DATE_OF_EXPORT',
          '2026-12-30',
          '2027-02-27',
          '30/12/2026',
          earlierYear('27 Feb 2027')
        ],
        [
          'Received',
          'RECEIVED_LOADS_FOR_EXPORT',
          'MONTH_RECEIVED_FOR_EXPORT',
          '2026-12-01',
          '2027-03-20',
          'Dec-26',
          earlierYear('20 Mar 2027')
        ],
        [
          'Exported (sections 1, 2 and 3)',
          'RECEIVED_LOADS_FOR_EXPORT',
          'DATE_OF_EXPORT',
          '2026-12-30T00:00:00.000Z',
          '2027-02-27',
          '2026-12-30T00:00:00.000Z',
          'Check this value'
        ],
        [
          'Exported (sections 1, 2 and 3)',
          'RECEIVED_LOADS_FOR_EXPORT',
          'DATE_OF_EXPORT',
          '2026-12-30',
          undefined,
          '30/12/2026',
          'Check this value'
        ]
      ])(
        'should show an earlier-year date on %s (%s %s %s) with deadline %s',
        async (
          [
            sheet,
            table,
            header,
            actual,
            deadline,
            expectedValue,
            expectedProblem
          ],
          { server }
        ) => {
          mockFetchSummaryLogStatus.mockResolvedValueOnce(
            failedStatus({
              status: summaryLogStatuses.invalid,
              validation: {
                failures: [
                  {
                    code: 'INVALID_DATE',
                    errorCode: 'DATE_BEFORE_SUMMARY_LOG_YEAR',
                    actual,
                    expected: 2027,
                    deadline,
                    location: {
                      sheet,
                      table,
                      row: 8,
                      rowId: '1001',
                      column: 'U',
                      header
                    }
                  }
                ]
              }
            })
          )

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const cellTable = getByRole(pageBody(result), 'table')
          const [, , , , value, problem] = rowCells(dataRows(cellTable)[0])

          expect(value).toBe(expectedValue)
          expect(problem).toBe(expectedProblem)
        }
      )

      it('should show a future date with the date entered and the future date message', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                {
                  code: 'INVALID_DATE',
                  errorCode: 'FUTURE_DATE',
                  actual: '2026-11-28',
                  location: {
                    sheet: 'Exported (sections 1, 2 and 3)',
                    table: 'RECEIVED_LOADS_FOR_EXPORT',
                    row: 8,
                    rowId: '1001',
                    column: 'U',
                    header: 'DATE_OF_EXPORT'
                  }
                }
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')
        const [, , , , value, problem] = rowCells(dataRows(table)[0])

        expect(value).toBe('28/11/2026')
        expect(problem).toBe(
          'Date cannot be in the future. Correct it or remove it until that date is no longer in the future.'
        )
      })

      it.for([
        [
          'DATE_RECEIVED_BY_OSR',
          'Date received by OSR',
          '1999-03-01',
          '01/03/1999'
        ],
        ['DATE_OF_EXPORT', 'Date of export', '2024-02-30', '2024-02-30'],
        ['DATE_OF_EXPORT', 'Date of export', '03/01/2028', '03/01/2028'],
        [
          'MONTH_RECEIVED_FOR_EXPORT',
          'Month received for export',
          '2027-01-01',
          'Jan-27'
        ],
        [
          'MONTH_RECEIVED_FOR_REPROCESSING',
          'Month received for reprocessing',
          '2027-09-15',
          'Sep-27'
        ],
        ['NET_WEIGHT', 'Net weight', '2027-01-01', '2027-01-01']
      ])(
        'should show %s %s entered as %s as it appears in the template (%s)',
        async ([header, columnLabel, actual, expectedValue], { server }) => {
          mockFetchSummaryLogStatus.mockResolvedValueOnce(
            failedStatus({
              status: summaryLogStatuses.invalid,
              validation: {
                failures: [
                  {
                    code: 'INVALID_DATE',
                    errorCode: 'MUST_BE_A_VALID_DATE',
                    actual,
                    location: {
                      sheet: 'Received',
                      table: 'RECEIVED_LOADS_FOR_EXPORT',
                      row: 8,
                      rowId: '1001',
                      column: 'G',
                      header
                    }
                  }
                ]
              }
            })
          )

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          const table = getByRole(pageBody(result), 'table')
          const [, , label, , value] = rowCells(dataRows(table)[0])

          expect(label).toBe(columnLabel)
          expect(value).toBe(expectedValue)
        }
      )

      it('should show a human-readable column label, not the raw header code', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                {
                  errorCode: 'MUST_BE_VALID_EWC_CODE',
                  actual: '99',
                  location: {
                    sheet: 'Received',
                    table: 'RECEIVED_LOADS_FOR_REPROCESSING',
                    row: 9,
                    rowId: '1002',
                    column: 'F',
                    header: 'EWC_CODE'
                  }
                }
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')
        const [, , columnCell] = rowCells(dataRows(table)[0])

        expect(columnCell).toBe('EWC code')
      })

      it('should fall back to the worksheet name as the Section when the table has no distinct label', async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                {
                  errorCode: 'MUST_BE_A_NUMBER',
                  actual: 'x',
                  location: {
                    sheet: 'Reprocessing',
                    table: 'UNMAPPED_TABLE',
                    row: 8,
                    rowId: '1001',
                    column: 'D',
                    header: 'NET_WEIGHT'
                  }
                }
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')
        const [, sectionCell] = rowCells(dataRows(table)[0])

        expect(sectionCell).toBe('Reprocessing')
      })

      it('should rowspan the Row ID across a record with multiple failing cells', async ({
        server
      }) => {
        const failingCell = (column, header) => ({
          errorCode: 'MUST_BE_A_NUMBER',
          actual: 'x',
          location: {
            sheet: 'Received',
            table: 'RECEIVED_LOADS_FOR_REPROCESSING',
            row: 8,
            rowId: '1000',
            column,
            header
          }
        })

        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: {
              failures: [
                failingCell('K', 'GROSS_WEIGHT'),
                failingCell('L', 'TARE_WEIGHT'),
                failingCell('M', 'PALLET_WEIGHT')
              ]
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const table = getByRole(pageBody(result), 'table')
        const rows = dataRows(table)
        const rowIdCells = getAllByRole(table, 'cell').filter(
          (cell) => cell.textContent?.trim() === '1000'
        )
        const sectionCells = getAllByRole(table, 'cell').filter(
          (cell) => cell.textContent?.trim() === 'Loads received'
        )

        expect(rowIdCells).toHaveLength(1)
        expect(rowIdCells[0].getAttribute('rowspan')).toBe('3')
        expect(sectionCells).toHaveLength(1)
        expect(sectionCells[0].getAttribute('rowspan')).toBe('3')
        expect(rows).toHaveLength(3)
      })
    })

    // Codes that resolve via the direct-key fallback to their own
    // `failure.<code>` copy. Without that copy they would silently render the
    // technical-error defaultValue, so each case asserts the tailored message
    // AND the absence of the fallback.
    const technicalErrorCopy =
      'Sorry, there is a problem with the service - try again later'

    it.for([
      {
        errorCode: 'FILE_EMPTY',
        status: summaryLogStatuses.rejected,
        copy: 'The selected file is empty'
      },
      {
        errorCode: 'FILE_TOO_LARGE',
        status: summaryLogStatuses.rejected,
        copy: 'The selected file must be smaller than 100MB'
      },
      {
        errorCode: 'FILE_WRONG_TYPE',
        status: summaryLogStatuses.rejected,
        copy: 'The selected file must be a .XLSX'
      },
      {
        errorCode: 'PROCESSING_TYPE_DATA_INVALID',
        status: summaryLogStatuses.invalid,
        copy: 'There is a problem with your registration - please contact support'
      },
      {
        errorCode: 'TEMPLATE_VERSION_REQUIRED',
        status: summaryLogStatuses.invalid,
        copy: 'The template version could not be determined'
      },
      {
        errorCode: 'TEMPLATE_VERSION_INVALID',
        status: summaryLogStatuses.invalid,
        copy: 'The template version is not recognised'
      },
      {
        errorCode: 'TEMPLATE_YEAR_INVALID',
        status: summaryLogStatuses.invalid,
        copy: 'The template version is not recognised'
      },
      {
        errorCode: 'TEMPLATE_YEAR_MISMATCH',
        status: summaryLogStatuses.invalid,
        copy: "The summary log template you're uploading is incorrect - make sure you download the correct template for your registration or accreditation"
      }
    ])(
      'status: $status with $errorCode - should render its tailored failure copy, not the technical-error fallback',
      async ({ errorCode, status, copy }, { server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status,
            validation: { failures: [{ errorCode }] }
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const { body } = new JSDOM(result).window.document

        expect(statusCode).toBe(statusCodes.ok)
        expect(getByText(body, copy)).toBeDefined()
        expect(queryByText(body, technicalErrorCopy)).toBeNull()
      }
    )

    it('status: invalid with TEMPLATE_YEAR_MISMATCH - should name the selected and expected years', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'TEMPLATE_YEAR_MISMATCH',
                expected: 2027,
                actual: 2026
              }
            ]
          }
        })
      )

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document
      const message = getByText(body, /The file you selected is your 2026/)

      expect(message.innerHTML).toMatch(
        /The file you selected is your 2026 summary log\.<br>You need to update and upload your 2027 summary log\./
      )
      expect(queryByText(body, technicalErrorCopy)).toBeNull()
    })

    it('status: rejected - should initiate upload with pre-signed URL', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.rejected,
        year: 2027,
        ledgerAccreditation: accreditedLedger,
        validation: {
          failures: [{ errorCode: 'FILE_VIRUS_DETECTED' }]
        }
      })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain(`action="${mockUploadUrl}"`)
      expect(initiateSummaryLogUpload).toHaveBeenCalledWith({
        keys: { organisationNumber, registrationNumber },
        year: 2027,
        accredited: true,
        redirectUrl: `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs/{summaryLogId}`,
        backendToken: 'test-id-token'
      })
    })

    it('status: rejected - should not initiate an upload for a regulator', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.rejected,
          validation: {
            failures: [{ errorCode: 'FILE_VIRUS_DETECTED' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: buildMockAuth({
          provider: OIDC_ENTRA_ID,
          idToken: 'test-id-token',
          ...sessionIdentity(IDENTITIES.regulator)
        })
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(initiateSummaryLogUpload).not.toHaveBeenCalled()
      expect(result).not.toContain('<form')
    })

    it('status: rejected without validation - should show validation failures page with technical error', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({ status: summaryLogStatuses.rejected })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain(
        'Sorry, there is a problem with the service - try again later'
      )
    })

    it('status: invalid with validation failures - should show validation failures page with correct content', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'REGISTRATION_MISMATCH' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain('We found 1 error in your summary log')
      expect(result).toContain(
        'Registration number on summary log&#39;s &#39;Cover&#39; tab is missing or incorrect'
      )
      expect(result).not.toStrictEqual(enablesClientSidePolling())
    })

    it('status: invalid with validation failures - should show re-upload form and cancel button', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'REGISTRATION_MISMATCH' }]
          }
        })
      )

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Upload updated XLSX file')
      expect(result).toContain('Continue')
      expect(result).toContain('Cancel and return to home')
    })

    it.for([
      summaryLogStatuses.invalid,
      summaryLogStatuses.rejected,
      summaryLogStatuses.validationFailed,
      summaryLogStatuses.submissionFailed
    ])(
      "status: %s - links back and Cancel to the materials homepage for the summary log's year",
      async (status, { server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status,
          year: 2027,
          ledgerAccreditation: accreditedLedger
        })

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })
        const { body } = new JSDOM(result).window.document

        const homepage = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/2027`
        expect(
          getByRole(body, 'link', { name: 'Back' }).getAttribute('href')
        ).toBe(homepage)
        expect(
          getByRole(body, 'button', {
            name: 'Cancel and return to home'
          }).getAttribute('href')
        ).toBe(homepage)
      }
    )

    it('re-uploads a registered-only summary log to the registered-only materials homepage', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.invalid,
        year: 2026,
        ledgerAccreditation: registeredOnlyLedger
      })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })
      const { body } = new JSDOM(result).window.document

      const homepage = `/organisations/${organisationNumber}/registrations/${registrationNumber}/2026`
      expect(
        getByRole(body, 'link', { name: 'Back' }).getAttribute('href')
      ).toBe(homepage)
      expect(
        getByRole(body, 'button', {
          name: 'Cancel and return to home'
        }).getAttribute('href')
      ).toBe(homepage)
      expect(initiateSummaryLogUpload).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2026, accredited: false })
      )
    })

    it('status: invalid - should initiate upload with pre-signed URL', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.invalid,
        year: 2027,
        ledgerAccreditation: accreditedLedger,
        validation: {
          failures: [{ errorCode: 'REGISTRATION_MISMATCH' }]
        }
      })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain(`action="${mockUploadUrl}"`)
      expect(initiateSummaryLogUpload).toHaveBeenCalledWith({
        keys: { organisationNumber, registrationNumber },
        year: 2027,
        accredited: true,
        redirectUrl: `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs/{summaryLogId}`,
        backendToken: 'test-id-token'
      })
    })

    it('status: invalid with SEQUENTIAL_ROW_REMOVED alongside another failure - should render both the composite block and the other failure message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'SEQUENTIAL_ROW_REMOVED',
                location: { sheet: 'Received' }
              },
              { errorCode: 'HEADER_REQUIRED' }
            ]
          }
        })
      )

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain(
        'Since your summary log was last submitted, rows have been removed from:'
      )
      expect(result).toContain(
        'The columns in the file you selected have been changed'
      )
    })

    it.for([
      {
        label: 'one sheet',
        failures: [
          {
            errorCode: 'SEQUENTIAL_ROW_REMOVED',
            location: { sheet: 'Exported (sections 1, 2 and 3)' }
          }
        ],
        expectedBullets: ['Exported (sections 1, 2 and 3)']
      },
      {
        label: 'multiple sheets listed once each',
        failures: [
          {
            errorCode: 'SEQUENTIAL_ROW_REMOVED',
            location: { sheet: 'Exported (sections 1, 2 and 3)' }
          },
          {
            errorCode: 'SEQUENTIAL_ROW_REMOVED',
            location: { sheet: 'Sent on (sections 4 and 5)' }
          }
        ],
        expectedBullets: [
          'Exported (sections 1, 2 and 3)',
          'Sent on (sections 4 and 5)'
        ]
      },
      {
        label: 'duplicate sheet deduped to one bullet',
        failures: [
          {
            errorCode: 'SEQUENTIAL_ROW_REMOVED',
            location: { sheet: 'Exported (sections 1, 2 and 3)' }
          },
          {
            errorCode: 'SEQUENTIAL_ROW_REMOVED',
            location: { sheet: 'Exported (sections 1, 2 and 3)' }
          }
        ],
        expectedBullets: ['Exported (sections 1, 2 and 3)']
      },
      {
        label: 'missing sheet falls back to Unknown',
        failures: [{ errorCode: 'SEQUENTIAL_ROW_REMOVED' }],
        expectedBullets: ['Unknown']
      }
    ])(
      'status: invalid with SEQUENTIAL_ROW_REMOVED ($label) - should list affected sheets as bullets with preamble and closing',
      async ({ failures, expectedBullets }, { server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce(
          failedStatus({
            status: summaryLogStatuses.invalid,
            validation: { failures }
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        const { body } = new JSDOM(result).window.document
        const bullets = getAllByRole(
          getByTestId(body, 'app-page-body'),
          'listitem'
        ).map((li) => li.textContent?.trim())

        expect(statusCode).toBe(statusCodes.ok)
        expect(bullets).toStrictEqual(expectedBullets)
        expect(
          getAllByText(
            body,
            'Since your summary log was last submitted, rows have been removed from:'
          )
        ).toHaveLength(1)
        expect(
          getByText(
            body,
            'The rows must be re-added before you can submit your file.'
          )
        ).toBeDefined()
        expect(
          getByText(body, /We found 1 error in your summary log/)
        ).toBeDefined()
      }
    )

    it('status: invalid with unknown failure code - should show technical error message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'SOME_UNKNOWN_CODE' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain(
        'Sorry, there is a problem with the service - try again later'
      )
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: invalid with data entry failures - should show single deduplicated message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              { errorCode: 'VALUE_OUT_OF_RANGE' },
              { errorCode: 'INVALID_TYPE' },
              { errorCode: 'VALUE_OUT_OF_RANGE' }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        getByText(body, 'Your summary log cannot be uploaded')
      ).toBeDefined()
      expect(
        getAllByText(
          body,
          "The selected file contains data that's been entered incorrectly - check that the data you've entered matches the examples provided in the summary log"
        )
      ).toHaveLength(1)
    })

    it('status: invalid with mixed failures - should show data entry message and other failures', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              { errorCode: 'VALUE_OUT_OF_RANGE' },
              { errorCode: 'REGISTRATION_MISMATCH' },
              { errorCode: 'INVALID_TYPE' }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains data that&#39;s been entered incorrectly'
      )
      expect(result).toContain(
        'Registration number on summary log&#39;s &#39;Cover&#39; tab is missing or incorrect'
      )
    })

    it('status: invalid with material failure - should show material invalid message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'MATERIAL_MISMATCH' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'Material on summary log&#39;s &#39;Cover&#39; tab is missing or incorrect'
      )
    })

    it('status: invalid with accreditation failure - should show accreditation invalid message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'ACCREDITATION_MISMATCH' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'Accreditation number on summary log&#39;s &#39;Cover&#39; tab is missing or incorrect'
      )
    })

    it('status: invalid with processing type failure - should show template incorrect message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'PROCESSING_TYPE_MISMATCH' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The summary log template you&#39;re uploading is incorrect'
      )
    })

    it('status: invalid with SPREADSHEET_MALFORMED_MARKERS failure - should show malformed template message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'SPREADSHEET_MALFORMED_MARKERS' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The summary log template you&#39;re uploading is incorrect'
      )
    })

    it('status: invalid with SPREADSHEET_INVALID_ERROR failure - should show malformed template message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: 'SPREADSHEET_INVALID_ERROR' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The summary log template you&#39;re uploading is incorrect'
      )
    })

    it('status: invalid with multiple spreadsheet failures - should show single deduplicated message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              { errorCode: 'SPREADSHEET_MALFORMED_MARKERS' },
              { errorCode: 'SPREADSHEET_INVALID_ERROR' }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document

      expect(statusCode).toBe(statusCodes.ok)
      // Should only appear once (deduplicated)
      expect(
        getAllByText(
          body,
          "The summary log template you're uploading is incorrect - make sure you download the correct template for your registration or accreditation"
        )
      ).toHaveLength(1)
    })

    it.for([
      'FILE_UPLOAD_FAILED',
      'FILE_DOWNLOAD_FAILED',
      'FILE_REJECTED',
      'VALIDATION_SYSTEM_ERROR',
      'UNKNOWN'
    ])('%s - should show technical error message', async (code, { server }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [{ errorCode: code }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'Sorry, there is a problem with the service - try again later'
      )
    })

    it('status: invalid with multiple technical errors - should show single deduplicated message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              { errorCode: 'FILE_UPLOAD_FAILED' },
              { errorCode: 'FILE_DOWNLOAD_FAILED' },
              { errorCode: 'VALIDATION_SYSTEM_ERROR' }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      const { body } = new JSDOM(result).window.document

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        getAllByText(
          body,
          'Sorry, there is a problem with the service - try again later'
        )
      ).toHaveLength(1)
    })

    it('status: invalid with NET_WEIGHT_CALCULATION_MISMATCH errorCode - should show calculated field mismatch message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'NET_WEIGHT_CALCULATION_MISMATCH',
                location: { header: 'NET_WEIGHT' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains values within the automatically calculated fields that differ from the correctly calculated values'
      )
    })

    it('status: invalid with weight numeric errorCode - should show weight format message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_A_NUMBER',
                location: { header: 'GROSS_WEIGHT' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains tonnage and weight values with formats that do not match the examples provided in the summary log'
      )
    })

    it('status: invalid with date errorCode on date header - should show date format message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_A_VALID_DATE',
                location: { header: 'DATE_LOAD_LEFT_SITE' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains date formats that do not match the examples provided in the summary log'
      )
    })

    it('status: invalid with yes/no errorCode on yes/no header - should show yes/no format message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_YES_OR_NO',
                location: { header: 'BAILING_WIRE_PROTOCOL' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains answers to Yes / No questions with formats that do not match the examples provided in the summary log'
      )
    })

    it('status: invalid with dropdown errorCode on dropdown header - should show dropdown format message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_VALID_RECYCLABLE_PROPORTION_METHOD',
                location: {
                  header: 'HOW_DID_YOU_CALCULATE_RECYCLABLE_PROPORTION'
                }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains values in some fields that have not been selected from within the drop-down provided'
      )
    })

    it('status: invalid with MUST_CONTAIN_ONLY_PERMITTED_CHARACTERS errorCode on free-text header - should show free-text message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_CONTAIN_ONLY_PERMITTED_CHARACTERS',
                location: { header: 'CONTAINER_NUMBER' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains unacceptable content within the fields that accept free text'
      )
    })

    it('status: invalid with ID errorCode on ID header - should show ID format message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_3_DIGIT_ID',
                location: { header: 'OSR_ID' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains values in ID fields with formats that do not match the 3 digit format of the examples provided in the summary log'
      )
    })

    it('status: invalid with percentage errorCode on percentage header - should show percentage format message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_AT_LEAST_ZERO',
                location: { header: 'RECYCLABLE_PROPORTION_PERCENTAGE' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains percentage values with formats that do not match the examples provided in the summary log'
      )
    })

    it('status: invalid with known errorCode but unrecognised header - should show safety net fallback', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_A_VALID_DATE',
                location: { header: 'SOME_DATE_FIELD' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains data that&#39;s been entered incorrectly'
      )
    })

    it('status: invalid with completely unrecognised errorCode - should show technical error as fallback', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'SOMETHING_TOTALLY_UNKNOWN',
                location: { header: 'WHATEVER' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'Sorry, there is a problem with the service - try again later'
      )
    })

    it('status: invalid with unknown errorCode alongside real failures - should strip technical error', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'MUST_BE_A_NUMBER',
                location: { header: 'GROSS_WEIGHT' }
              },
              {
                errorCode: 'SOMETHING_TOTALLY_UNKNOWN',
                location: { header: 'WHATEVER' }
              }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains tonnage and weight values with formats that do not match the examples provided in the summary log'
      )
      expect(result).not.toContain(
        'Sorry, there is a problem with the service - try again later'
      )
    })

    it('status: invalid with mixed errorCode failures - should show correct deduplicated messages', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: [
              {
                errorCode: 'NET_WEIGHT_CALCULATION_MISMATCH',
                location: { header: 'NET_WEIGHT' }
              },
              {
                errorCode: 'MUST_BE_A_NUMBER',
                location: { header: 'GROSS_WEIGHT' }
              },
              { errorCode: 'REGISTRATION_MISMATCH' }
            ]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        'The selected file contains values within the automatically calculated fields that differ from the correctly calculated values'
      )
      expect(result).toContain(
        'The selected file contains tonnage and weight values with formats that do not match the examples provided in the summary log'
      )
      expect(result).toContain(
        'Registration number on summary log&#39;s &#39;Cover&#39; tab is missing or incorrect'
      )
    })

    it('status: invalid with empty validation failures - should show technical error message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.invalid,
          validation: {
            failures: []
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain(
        'Sorry, there is a problem with the service - try again later'
      )
      expect(result).toContain('Upload updated XLSX file')
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: invalid without validation object - should show technical error message', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({ status: summaryLogStatuses.invalid })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain(
        'Sorry, there is a problem with the service - try again later'
      )
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: validation_failed - should show validation failures page with re-upload option', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({
          status: summaryLogStatuses.validationFailed,
          validation: {
            failures: [{ errorCode: 'PROCESSING_FAILED' }]
          }
        })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain('Upload updated XLSX file')
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: validation_failed - should initiate upload for re-upload', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validationFailed,
        year: 2027,
        ledgerAccreditation: accreditedLedger
      })

      await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(initiateSummaryLogUpload).toHaveBeenCalledWith({
        keys: { organisationNumber, registrationNumber },
        year: 2027,
        accredited: true,
        redirectUrl: `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs/{summaryLogId}`,
        backendToken: 'test-id-token'
      })
    })

    it('status: submission_failed - should show validation failures page with re-upload option', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        failedStatus({ status: summaryLogStatuses.submissionFailed })
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Your summary log cannot be uploaded')
      expect(result).toContain('Upload updated XLSX file')
      expect(statusCode).toBe(statusCodes.ok)
    })

    it('status: submission_failed - should initiate upload for re-upload', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.submissionFailed,
        year: 2027,
        ledgerAccreditation: accreditedLedger
      })

      await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(initiateSummaryLogUpload).toHaveBeenCalledWith({
        keys: { organisationNumber, registrationNumber },
        year: 2027,
        accredited: true,
        redirectUrl: `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs/{summaryLogId}`,
        backendToken: 'test-id-token'
      })
    })

    it.for(
      [
        summaryLogStatuses.invalid,
        summaryLogStatuses.rejected,
        summaryLogStatuses.validationFailed,
        summaryLogStatuses.submissionFailed
      ].flatMap((status) => [
        { status, ledger: 'no', ledgerAccreditation: undefined },
        { status, ledger: 'an unknown', ledgerAccreditation: unknownLedger }
      ])
    )(
      'status: $status - fails for a summary log with $ledger ledger accreditation, starting no upload',
      async ({ status, ledgerAccreditation }, { server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status,
          year: 2026,
          ledgerAccreditation
        })

        const { statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
        expect(initiateSummaryLogUpload).not.toHaveBeenCalled()
      }
    )

    describe('status: superseded', () => {
      it("should show superseded page with link to the organisation's home for the summary log's year", async ({
        server
      }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.superseded,
          year: 2027
        })

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('This summary log has been replaced')
        expect(result).toContain(
          'A newer summary log has been uploaded. This upload is no longer being processed.'
        )
        const { body } = new JSDOM(result).window.document
        expect(
          getByRole(body, 'link', { name: 'Return to home' }).getAttribute(
            'href'
          )
        ).toBe(`/organisations/${organisationNumber}/2027`)
      })

      it('should not enable client-side polling', async ({ server }) => {
        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.superseded,
          year: 2026
        })

        const { result } = await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(result).not.toStrictEqual(enablesClientSidePolling())
      })

      it('should not initiate upload', async ({ server }) => {
        const initialCallCount = mockInitiateSummaryLogUpload.mock.calls.length

        mockFetchSummaryLogStatus.mockResolvedValueOnce({
          status: summaryLogStatuses.superseded,
          year: 2026
        })

        await server.inject({
          method: 'GET',
          url,
          auth: mockAuth
        })

        expect(initiateSummaryLogUpload).toHaveBeenCalledTimes(initialCallCount)
      })
    })

    it('status: superseded - should not enable client-side polling', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.superseded,
        year: 2026
      })

      const { result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).not.toStrictEqual(enablesClientSidePolling())
    })
  })

  describe('unexpected status handling', () => {
    it('unexpected status - should show error page', async ({ server }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: 'some_unknown_status'
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toContain('Error checking status')
      expect(result).toContain('Unable to check upload status')
      expect(statusCode).toBe(statusCodes.ok)
    })
  })

  describe('error handling', () => {
    it('should show 404 error page when summary log not found', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockRejectedValueOnce(Boom.notFound())

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toStrictEqual(expect.stringContaining('Page not found'))
      expect(statusCode).toBe(statusCodes.notFound)
    })

    it('should show 500 error page when backend fetch fails', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockRejectedValueOnce(
        Boom.internal('Failed to fetch')
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(result).toStrictEqual(
        expect.stringContaining('Something went wrong')
      )
      expect(statusCode).toBe(statusCodes.internalServerError)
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
})

describe('summary log check view', () => {
  const organisationNumber = '500118'
  const registrationNumber = 'R26ER5001180041PL'
  const summaryLogId = '789'
  const url = `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs/${summaryLogId}`

  /** @type {PeriodStatusByChange} */
  const ZERO_CHANGE = {
    balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
    nonBalanceAffecting: { count: 0, rows: [] }
  }

  const emptyPeriod = () => ({ added: ZERO_CHANGE, adjusted: ZERO_CHANGE })

  /** Make the current accredited waste balance available to the check page. */
  const givenWasteBalance = (availableAmount) => {
    mockFetchRegistrationWithAccreditation.mockResolvedValue(accredited2026)
    mockFetchOrganisationWasteBalances.mockResolvedValue({
      [accreditationNumber2026]: { amount: availableAmount, availableAmount }
    })
  }

  const renderMain = async (server) => {
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })
    const { body } = new JSDOM(result).window.document
    return { main: getByRole(body, 'main'), result, statusCode }
  }

  /** Minimal validated response so the check page renders its empty state. */
  const givenValidatedCheckPage = () => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })
  }

  beforeEach(() => {
    mockFetchSummaryLogStatus.mockReset().mockResolvedValue({
      status: 'preprocessing'
    })
    // No accreditation by default, so the projection panel stays hidden unless a
    // test opts in via givenWasteBalance().
    mockFetchRegistrationWithAccreditation
      .mockReset()
      .mockResolvedValue(registeredOnly)
    mockFetchOrganisationWasteBalances.mockReset().mockResolvedValue({})
  })

  it('status: validated - should render the check page without client-side polling', async ({
    server
  }) => {
    givenValidatedCheckPage()

    const { result } = await renderMain(server)

    expect(result).not.toStrictEqual(enablesClientSidePolling())
  })

  it("status: validated - should link to the home page for the summary log's year", async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2027,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    expect(
      getByRole(main, 'link', { name: 'return to home' }).getAttribute('href')
    ).toBe(`/organisations/${organisationNumber}/2027`)
  })

  it("status: validated - should title the page with the summary log's year", async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2027,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { result } = await renderMain(server)

    expect(new JSDOM(result).window.document.title).toMatch(
      /^Upload your summary log \(2027\) \|/
    )
  })

  it('renders all four populated accredited sections with balance language', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 5, tonnageDelta: 10 },
            nonBalanceAffecting: { count: 2 }
          },
          adjusted: {
            balanceAffecting: { count: 3, tonnageDelta: 6 },
            nonBalanceAffecting: { count: 1 }
          }
        },
        closedPeriodLoads: {
          added: {
            balanceAffecting: { count: 4, tonnageDelta: 8 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: {
            balanceAffecting: { count: 2, tonnageDelta: -4 },
            nonBalanceAffecting: { count: 1 }
          }
        }
      }
    })

    const { main, statusCode } = await renderMain(server)

    const hasHeading = (name) => Boolean(queryByRole(main, 'heading', { name }))
    const hasText = (text) => Boolean(queryByText(main, text))
    const hasAnyText = (text) => queryAllByText(main, text).length > 0

    // A single structural assertion of the whole rendered page: every section
    // heading and caption present, plus the counts that carry meaning (the
    // "not relevant" heading appears in both periods).
    expect({
      statusCode,
      openNewLoadsHeading: hasHeading('Open periods: new loads'),
      openNewLoadsCaption: hasText(
        'The new loads will add 10.00 tonnes to your waste balance.'
      ),
      openNewLoadsAddedHeading: hasHeading(
        '5 new loads will be recorded (and will add to your waste balance)'
      ),
      loadsIncludeData: hasAnyText(
        'The loads include all the required summary log data.'
      ),
      openNewLoadsNotAddedHeading: hasHeading(
        '2 new loads will be recorded (but will NOT add to your waste balance)'
      ),
      openAdjustedLoadsHeading: hasHeading('Open periods: adjusted loads'),
      openAdjustedLoadsCaption: hasText(
        'The adjusted loads will add 6.00 tonnes to your waste balance.'
      ),
      openAdjustedReflectedHeading: hasHeading(
        '3 adjusted loads will be recorded (and will reflect in your waste balance)'
      ),
      adjustedReflectedBody: hasAnyText(
        "These loads could 'add to' or 'remove from' your waste balance, depending on the adjustment."
      ),
      notRelevantHeadings: queryAllByRole(main, 'heading', {
        name: '1 change is NOT relevant to your waste balance'
      }).length,
      closedNewLoadsHeading: hasHeading('Closed periods: new loads'),
      closedNewLoadsAddedHeading: hasHeading(
        '4 new loads will be recorded (and will add to your waste balance)'
      ),
      closedAdjustedLoadsHeading: hasHeading('Closed periods: adjusted loads'),
      closedAdjustedLoadsCaption: hasText(
        'The adjusted loads will remove 4.00 tonnes from your waste balance.'
      )
    }).toStrictEqual({
      statusCode: statusCodes.ok,
      openNewLoadsHeading: true,
      openNewLoadsCaption: true,
      openNewLoadsAddedHeading: true,
      loadsIncludeData: true,
      openNewLoadsNotAddedHeading: true,
      openAdjustedLoadsHeading: true,
      openAdjustedLoadsCaption: true,
      openAdjustedReflectedHeading: true,
      adjustedReflectedBody: true,
      notRelevantHeadings: 2,
      closedNewLoadsHeading: true,
      closedNewLoadsAddedHeading: true,
      closedAdjustedLoadsHeading: true,
      closedAdjustedLoadsCaption: true
    })
  })

  it('hides the tonnage caption when a section has no net tonnage change', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0 },
            nonBalanceAffecting: { count: 3 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    expect(
      getByRole(main, 'heading', {
        name: '3 new loads will be recorded (but will NOT add to your waste balance)'
      })
    ).toBeDefined()
    expect(queryByText(main, /will add .* tonnes/)).toBeNull()
  })

  it('renders totals-only section headings for registered-only', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      processingType: 'EXPORTER_REGISTERED_ONLY',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0 },
            nonBalanceAffecting: { count: 4 }
          },
          adjusted: {
            balanceAffecting: { count: 0, tonnageDelta: 0 },
            nonBalanceAffecting: { count: 2 }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasHeading = (name) => Boolean(queryByRole(main, 'heading', { name }))

    // The totals-only headings carry no balance suffix (the accredited variant
    // would read "... (and added to your waste balance)").
    expect({
      openNewLoadsHeading: hasHeading('Open periods: new loads'),
      regOnlyNewLoadsHeading: hasHeading('4 new loads will be recorded'),
      regOnlyAdjustedLoadsHeading: hasHeading(
        '2 adjusted loads will be recorded'
      )
    }).toStrictEqual({
      openNewLoadsHeading: true,
      regOnlyNewLoadsHeading: true,
      regOnlyAdjustedLoadsHeading: true
    })
  })

  it('hides the closed sections when only the open period has changes', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 1, tonnageDelta: 2 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    expect(
      getByRole(main, 'heading', { name: 'Open periods: new loads' })
    ).toBeDefined()
    expect(
      queryByRole(main, 'heading', { name: 'Closed periods: new loads' })
    ).toBeNull()
    expect(
      queryByRole(main, 'heading', { name: 'Closed periods: adjusted loads' })
    ).toBeNull()
  })

  it('hides the open sections when only the closed period has changes', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: {
          added: {
            balanceAffecting: { count: 1, tonnageDelta: 2 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: ZERO_CHANGE
        }
      }
    })

    const { main } = await renderMain(server)

    expect(
      getByRole(main, 'heading', { name: 'Closed periods: new loads' })
    ).toBeDefined()
    expect(
      queryByRole(main, 'heading', { name: 'Open periods: new loads' })
    ).toBeNull()
    expect(
      queryByRole(main, 'heading', { name: 'Open periods: adjusted loads' })
    ).toBeNull()
  })

  it('renders the four-section empty state when the whole page is empty', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    expect(
      getByText(main, 'No new loads have been added to your open period')
    ).toBeDefined()
    expect(
      getByText(main, 'No adjustments have been made to your open period')
    ).toBeDefined()
    expect(
      getByText(main, 'No new loads have been added to your closed periods')
    ).toBeDefined()
    expect(
      getByText(main, 'No adjustments have been made to your closed periods')
    ).toBeDefined()
  })

  it('returns a 500 when a validated response is missing loadsByReportingPeriod', async ({
    server
  }) => {
    // The backend always pairs a validated summary log with its period
    // aggregate; a missing loadsByReportingPeriod is a contract violation, so we
    // fail loudly rather than render a misleading empty page (enforced by the
    // loadsByReportingPeriod guard in renderCheckView).
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER'
    })

    const { result, statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })

    expect(statusCode).toBe(statusCodes.internalServerError)
    expect(result).toStrictEqual(
      expect.stringContaining('Something went wrong')
    )
  })

  it('returns a 500 when a validated response is missing processingType', async ({
    server
  }) => {
    // The backend requires processingType on every validated response, so a
    // missing one is a contract violation: fail loudly at the boundary rather
    // than render the page as though the operator were accredited.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { result, statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: mockAuth
    })

    expect(statusCode).toBe(statusCodes.internalServerError)
    expect(result).toStrictEqual(
      expect.stringContaining('Something went wrong')
    )
  })

  /* eslint-disable vitest/max-expects -- single request, asserting all the new page chrome copy */
  it('uses the new page heading, intro and submit copy', async ({ server }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2027,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main, result } = await renderMain(server)

    expect(
      getByRole(main, 'heading', {
        level: 1,
        name: 'Summary log Upload your summary log (2027)'
      })
    ).toBeDefined()
    expect(
      getByRole(main, 'button', { name: 'Upload summary log' })
    ).toBeDefined()
    // The legacy "Check the following..." intro line is gone from the new page
    expect(queryByText(main, /Check the following/)).toBeNull()
    expect(result).toStrictEqual(expect.not.stringContaining('Confirm upload'))

    // The inset uses the new wording, not the legacy copy
    expect(
      getByText(main, /Your data will not be saved until you upload it\./)
    ).toBeDefined()
    expect(
      getByRole(main, 'link', { name: 'choose the file again' })
    ).toBeDefined()
    expect(result).toStrictEqual(
      expect.not.stringContaining('upload an updated summary log')
    )
  })
  /* eslint-enable vitest/max-expects */

  it("renders a submit form and links to the accredited upload page for the summary log's year", async ({
    server
  }) => {
    mockFetchRegistrationWithAccreditation.mockResolvedValue(accredited2027)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2027,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main, result } = await renderMain(server)

    expect(result).toStrictEqual(
      expect.stringContaining(
        'action="/organisations/500118/registrations/R26ER5001180041PL/summary-logs/789/submit"'
      )
    )
    expect(result).toStrictEqual(
      expect.stringContaining('govuk-section-break--visible')
    )

    const uploadPage =
      '/organisations/500118/registrations/R26ER5001180041PL/accreditations/2027/summary-logs/upload'
    expect(
      getByRole(main, 'button', {
        name: 'Go back to previous page'
      }).getAttribute('href')
    ).toBe(uploadPage)
    expect(
      getByRole(main, 'link', { name: 'choose the file again' }).getAttribute(
        'href'
      )
    ).toBe(uploadPage)
  })

  it("links a registered-only operator to the registered-only upload page for the summary log's year", async ({
    server
  }) => {
    mockFetchRegistrationWithAccreditation.mockResolvedValue(registeredOnly)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      processingType: 'EXPORTER_REGISTERED_ONLY',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const uploadPage =
      '/organisations/500118/registrations/R26ER5001180041PL/2026/summary-logs/upload'
    expect(
      getByRole(main, 'button', {
        name: 'Go back to previous page'
      }).getAttribute('href')
    ).toBe(uploadPage)
    expect(
      getByRole(main, 'link', { name: 'choose the file again' }).getAttribute(
        'href'
      )
    ).toBe(uploadPage)
  })

  it.for([
    { ledger: 'no', ledgerAccreditation: undefined },
    { ledger: 'an unknown', ledgerAccreditation: unknownLedger }
  ])(
    'fails for a summary log with $ledger ledger accreditation',
    async ({ ledgerAccreditation }, { server }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2026,
        ledgerAccreditation,
        processingType: 'EXPORTER_REGISTERED_ONLY',
        loadsByReportingPeriod: {
          openPeriodLoads: emptyPeriod(),
          closedPeriodLoads: emptyPeriod()
        }
      })

      const { statusCode } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.internalServerError)
    }
  )

  it('links a registered-only summary log to the registered-only upload page, even once the registration is accredited for its year', async ({
    server
  }) => {
    mockFetchRegistrationWithAccreditation.mockResolvedValue(accredited2026)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      processingType: 'EXPORTER_REGISTERED_ONLY',
      loadsByReportingPeriod: {
        openPeriodLoads: emptyPeriod(),
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const uploadPage =
      '/organisations/500118/registrations/R26ER5001180041PL/2026/summary-logs/upload'
    expect(
      getByRole(main, 'button', {
        name: 'Go back to previous page'
      }).getAttribute('href')
    ).toBe(uploadPage)
    expect(
      getByRole(main, 'link', { name: 'choose the file again' }).getAttribute(
        'href'
      )
    ).toBe(uploadPage)
  })

  it('shows the projected waste balance panel for an accredited operator with a non-zero delta', async ({
    server
  }) => {
    givenWasteBalance(100)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 5, tonnageDelta: 10 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { result } = await renderMain(server)

    expect(result).toStrictEqual(
      expect.stringContaining(
        'If you upload this summary log to create a new report, your waste balance will be'
      )
    )
    expect(result).toStrictEqual(
      expect.stringContaining('<strong>110.00</strong>')
    )
    expect(result).toStrictEqual(expect.stringContaining('(from 100.00)'))
  })

  it("projects from the balance of the summary log's accreditation", async ({
    server
  }) => {
    mockFetchRegistrationWithAccreditation.mockImplementation(accreditedByYear)
    mockFetchOrganisationWasteBalances.mockResolvedValue(balancesForBothYears())
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      processingType: 'EXPORTER',
      year: 2027,
      ledgerAccreditation: accreditedLedger,
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 5, tonnageDelta: 10 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { result } = await renderMain(server)

    expect(fetchOrganisationWasteBalances).toHaveBeenCalledWith(
      accredited2026.organisation.organisationNumber,
      2027,
      'test-id-token'
    )
    expect(result).toStrictEqual(expect.stringContaining('(from 2,027.00)'))
  })

  it('shows the unchanged projection panel when the net tonnage delta is zero', async ({
    server
  }) => {
    givenWasteBalance(100)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0 },
            nonBalanceAffecting: { count: 3 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { result } = await renderMain(server)

    expect(result).toStrictEqual(
      expect.stringContaining(
        'If you upload this summary log to create a new report, your waste balance will still be'
      )
    )
    expect(result).toStrictEqual(
      expect.stringContaining('<strong>100.00</strong>')
    )
    // The unchanged wording carries no "(from ...)" suffix.
    expect(result).toStrictEqual(expect.not.stringContaining('(from'))
  })

  it('shows the unchanged projection panel when the deltas cancel to a sub-penny float residue', async ({
    server
  }) => {
    // 0.1 + 0.2 - 0.3 does not sum to exactly 0 in IEEE 754 (it lands on
    // ~5.5e-17). The rounded-to-2dp gate treats this as no change, so the panel
    // reads "will still be 100.00" rather than "will be 100.00 (from 100.00)".
    givenWasteBalance(100)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 1, tonnageDelta: 0.1 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: {
            balanceAffecting: { count: 1, tonnageDelta: 0.2 },
            nonBalanceAffecting: { count: 0 }
          }
        },
        closedPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: { count: 1, tonnageDelta: -0.3 },
            nonBalanceAffecting: { count: 0 }
          }
        }
      }
    })

    const { result } = await renderMain(server)

    expect(result).toStrictEqual(
      expect.stringContaining(
        'If you upload this summary log to create a new report, your waste balance will still be'
      )
    )
    expect(result).toStrictEqual(
      expect.stringContaining('<strong>100.00</strong>')
    )
    expect(result).toStrictEqual(expect.not.stringContaining('(from'))
  })

  it('hides the projection panel for a registered-only operator', async ({
    server
  }) => {
    givenWasteBalance(100)
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      processingType: 'EXPORTER_REGISTERED_ONLY',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0 },
            nonBalanceAffecting: { count: 4 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { result } = await renderMain(server)

    expect(result).toStrictEqual(
      expect.not.stringContaining(
        'If you upload this summary log to create a new report'
      )
    )
  })

  it('renders the page without the panel when the waste balance is unavailable', async ({
    server
  }) => {
    // Default mocks: no live accreditation, so no balance can be fetched.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 5, tonnageDelta: 10 },
            nonBalanceAffecting: { count: 0 }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main, result, statusCode } = await renderMain(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(
      getByRole(main, 'heading', { name: 'Open periods: new loads' })
    ).toBeDefined()
    expect(result).toStrictEqual(
      expect.not.stringContaining(
        'If you upload this summary log to create a new report'
      )
    )
  })

  it('lists new non-balance-affecting loads in an accordion with worksheet, row ID and reason', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 2,
              rows: [
                {
                  rowId: '5',
                  wasteRecordType: 'exported',
                  exclusionReasons: ['MISSING_REQUIRED_FIELD'],
                  tonnageDelta: 0
                },
                {
                  rowId: '8',
                  wasteRecordType: 'sentOn',
                  exclusionReasons: ['PRODUCT_WEIGHT_NOT_ADDED'],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      // Contributing worksheets carry no cautionary sub-heading: each row's own
      // reason already explains why it was excluded, so the heading is redundant.
      cautionaryLineCount: queryAllByText(
        main,
        'These loads could be missing required summary log data that stops them from adding to your waste balance.'
      ).length,
      disclosure: hasText('Show 2 loads'),
      exportedSection: hasText('Exported'),
      exportedRow: hasText('Row ID: 5. Required summary log data is missing'),
      sentOnSection: hasText('Sent on'),
      sentOnRow: hasText('Row ID: 8. Product weight is missing')
    }).toStrictEqual({
      cautionaryLineCount: 0,
      disclosure: true,
      exportedSection: true,
      exportedRow: true,
      sentOnSection: true,
      sentOnRow: true
    })
  })

  it('lists a fully by-design section under a neutral never-counts heading with each row id', async ({
    server
  }) => {
    // Every row in the Reprocessed section carries the by-design exclusion code,
    // so the section is by-design non-contributing: it renders the neutral
    // "never count" heading and lists each row id (never the raw code).
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 2,
              rows: [
                {
                  rowId: '4001',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                },
                {
                  rowId: '4002',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      bucketHeading: hasText(
        '2 new loads will be recorded (but will NOT add to your waste balance)'
      ),
      // The worksheet is labelled with no row-count suffix.
      section: hasText('Reprocessed'),
      countedHeading: hasText('Reprocessed (2 rows)'),
      neverCountsLine: hasText(
        'These loads would never count towards your waste balance.'
      ),
      rawCodeShown: hasText(
        'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
      ),
      // Each by-design row is now listed by id, without a per-row reason.
      firstRowIdShown: hasText('Row ID: 4001'),
      secondRowIdShown: hasText('Row ID: 4002')
    }).toStrictEqual({
      bucketHeading: true,
      section: true,
      countedHeading: false,
      neverCountsLine: true,
      rawCodeShown: false,
      firstRowIdShown: true,
      secondRowIdShown: true
    })
  })

  it('renders the never-counts heading only for the by-design worksheet in a mixed bucket', async ({
    server
  }) => {
    // A mixed non-balance-affecting bucket: the Received section carries a real
    // data problem (no sub-heading, just its per-row reason) alongside the
    // by-design Reprocessed section (never-counts heading + its row id listed).
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 2,
              rows: [
                {
                  rowId: '1001',
                  wasteRecordType: 'received',
                  exclusionReasons: ['MISSING_REQUIRED_FIELD'],
                  tonnageDelta: 0
                },
                {
                  rowId: '4001',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      bucketHeading: hasText(
        '2 new loads will be recorded (but will NOT add to your waste balance)'
      ),
      // The Received worksheet gets no sub-heading, only its per-row reason.
      cautionaryLine: hasText(
        'These loads could be missing required summary log data that stops them from adding to your waste balance.'
      ),
      receivedRowWithReason: hasText(
        'Row ID: 1001. Required summary log data is missing'
      ),
      // The Reprocessed worksheet gets the neutral never-counts heading and lists
      // its row id (no count suffix, no raw code).
      reprocessedSection: hasText('Reprocessed'),
      countedHeading: hasText('Reprocessed (1 row)'),
      neverCountsLine: hasText(
        'These loads would never count towards your waste balance.'
      ),
      byDesignRowIdShown: hasText('Row ID: 4001')
    }).toStrictEqual({
      bucketHeading: true,
      cautionaryLine: false,
      receivedRowWithReason: true,
      reprocessedSection: true,
      countedHeading: false,
      neverCountsLine: true,
      byDesignRowIdShown: true
    })
  })

  it('keeps a section expanded when a by-design row sits beside a real-reason row of the same worksheet', async ({
    server
  }) => {
    // Same worksheet (processed), one by-design row and one with a genuine data
    // problem. The worksheet is not wholly by-design, so it gets no sub-heading:
    // the real-reason row shows its reason, the by-design row lists as a plain id
    // (its code is dropped), and the never-counts heading does not appear.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 2,
              rows: [
                {
                  rowId: '4001',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                },
                {
                  rowId: '4002',
                  wasteRecordType: 'processed',
                  exclusionReasons: ['MISSING_REQUIRED_FIELD'],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      cautionaryLine: hasText(
        'These loads could be missing required summary log data that stops them from adding to your waste balance.'
      ),
      realReasonRow: hasText(
        'Row ID: 4002. Required summary log data is missing'
      ),
      byDesignRowPlain: hasText('Row ID: 4001'),
      sectionPlain: hasText('Reprocessed'),
      countedHeading: hasText('Reprocessed (2 rows)'),
      neverCountsLine: hasText(
        'These loads would never count towards your waste balance.'
      ),
      rawCodeShown: hasText(
        'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
      )
    }).toStrictEqual({
      cautionaryLine: false,
      realReasonRow: true,
      byDesignRowPlain: true,
      sectionPlain: true,
      countedHeading: false,
      neverCountsLine: false,
      rawCodeShown: false
    })
  })

  it('does not collapse a section when a by-design row also carries a real reason, surfacing that reason', async ({
    server
  }) => {
    // Defends the backend invariant that a by-design sheet emits the code alone.
    // Were a row ever to carry the code plus a real data reason, the section
    // must stay expanded so the data problem surfaces rather than being hidden
    // behind the "never counts" line.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 1,
              rows: [
                {
                  rowId: '4001',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE',
                    'MISSING_REQUIRED_FIELD'
                  ],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      rowWithRealReason: hasText(
        'Row ID: 4001. Required summary log data is missing'
      ),
      rawCodeShown: hasText(
        'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
      ),
      neverCountsLineShown: hasText(
        'These loads would never count towards your waste balance.'
      )
    }).toStrictEqual({
      rowWithRealReason: true,
      rawCodeShown: false,
      neverCountsLineShown: false
    })
  })

  it('lists registered-only by-design rows as plain row ids with no reason, code or balance line', async ({
    server
  }) => {
    // Registered-only rows carry the by-design code too, but the page has no
    // waste balance, so the code is simply dropped: rows stay as plain ids and
    // the accredited "never count" line does not appear.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      processingType: 'REPROCESSOR_REGISTERED_ONLY',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 1,
              rows: [
                {
                  rowId: '9',
                  wasteRecordType: 'received',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      receivedRow: hasText('Row ID: 9'),
      rawCodeShown: hasText(
        'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
      ),
      neverCountsLineShown: hasText(
        'These loads would never count towards your waste balance.'
      )
    }).toStrictEqual({
      receivedRow: true,
      rawCodeShown: false,
      neverCountsLineShown: false
    })
  })

  it('lists a by-design worksheet under the never-counts heading in the adjusted bucket', async ({
    server
  }) => {
    // The never-counts treatment applies to the adjusted "not relevant" bucket
    // too, not just new loads: a wholly by-design worksheet there lists its row
    // ids under the neutral never-counts heading rather than the raw code.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 2,
              rows: [
                {
                  rowId: '4001',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                },
                {
                  rowId: '4002',
                  wasteRecordType: 'processed',
                  exclusionReasons: [
                    'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
                  ],
                  tonnageDelta: 0
                }
              ]
            }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      neverCountsLine: hasText(
        'These loads would never count towards your waste balance.'
      ),
      firstRowIdShown: hasText('Row ID: 4001'),
      secondRowIdShown: hasText('Row ID: 4002'),
      rawCodeShown: hasText(
        'TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE'
      )
    }).toStrictEqual({
      neverCountsLine: true,
      firstRowIdShown: true,
      secondRowIdShown: true,
      rawCodeShown: false
    })
  })

  it('groups load rows by section in received, processed, exported, sent-on order', async ({
    server
  }) => {
    // Rows arrive jumbled; the page groups them under section labels in the
    // canonical summary-log flow order regardless of the order received.
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 3,
              rows: [
                {
                  rowId: '300',
                  wasteRecordType: 'sentOn',
                  exclusionReasons: [],
                  tonnageDelta: 0
                },
                {
                  rowId: '100',
                  wasteRecordType: 'received',
                  exclusionReasons: [],
                  tonnageDelta: 0
                },
                {
                  rowId: '200',
                  wasteRecordType: 'processed',
                  exclusionReasons: [],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const sectionLabels = [...main.querySelectorAll('dt')].map((dt) =>
      dt.textContent.trim()
    )
    expect(sectionLabels).toStrictEqual(['Received', 'Reprocessed', 'Sent on'])
  })

  // The adjusted balance-affecting bucket is split by direction: the +6 row
  // added to the balance (listed by id — an added row never carries a reason,
  // as an included row has no exclusions), and the -1 MISSING_REQUIRED_FIELD row
  // reduced it (listed with its reason). Missing data is now just a per-row
  // reason, not a separate "does NOT have all the required data" heading.
  it('splits adjusted balance-affecting loads into added and reduced sub-groups, each showing per-row reasons', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: {
              count: 2,
              tonnageDelta: 5,
              rows: [
                {
                  rowId: '1',
                  wasteRecordType: 'exported',
                  exclusionReasons: [],
                  tonnageDelta: 6
                },
                {
                  rowId: '2',
                  wasteRecordType: 'sentOn',
                  exclusionReasons: ['MISSING_REQUIRED_FIELD'],
                  tonnageDelta: -1
                }
              ]
            },
            nonBalanceAffecting: { count: 0, rows: [] }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      disclosure: hasText('Show 2 loads'),
      addedHeading: hasText('This load has added to your waste balance'),
      addedSection: hasText('Exported'),
      addedRow: hasText('Row ID: 1'),
      reducedHeading: hasText('This load has reduced your waste balance'),
      reducedSection: hasText('Sent on'),
      reducedRowWithReason: hasText(
        'Row ID: 2. Required summary log data is missing'
      )
    }).toStrictEqual({
      disclosure: true,
      addedHeading: true,
      addedSection: true,
      addedRow: true,
      reducedHeading: true,
      reducedSection: true,
      reducedRowWithReason: true
    })
  })

  // A still-included load corrected downward reduces the balance but carries no
  // exclusion reason, so it lists bare under the reduced heading — the reason
  // slot is filled only for rows that were excluded.
  it('lists an adjusted downward-corrected load bare under the reduced heading', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: {
              count: 1,
              tonnageDelta: -6,
              rows: [
                {
                  rowId: '1',
                  wasteRecordType: 'exported',
                  exclusionReasons: [],
                  tonnageDelta: -6
                }
              ]
            },
            nonBalanceAffecting: { count: 0, rows: [] }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      reducedHeading: hasText('This load has reduced your waste balance'),
      reducedRowBare: hasText('Row ID: 1'),
      addedHeadingAbsent: hasText('This load has added to your waste balance')
    }).toStrictEqual({
      reducedHeading: true,
      reducedRowBare: true,
      addedHeadingAbsent: false
    })
  })

  // The reported defect: a data-intact exclusion (a PRN was issued) keeps all
  // its data and only reduces the balance by reversing its earlier contribution.
  // It belongs under the reduced heading carrying its own reason, never under a
  // "missing data" heading with the reason hidden.
  it('shows the reason for an adjusted data-intact exclusion under the reduced heading', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: {
              count: 1,
              tonnageDelta: -2,
              rows: [
                {
                  rowId: '1046',
                  wasteRecordType: 'received',
                  exclusionReasons: ['PRN_ISSUED'],
                  tonnageDelta: -2
                }
              ]
            },
            nonBalanceAffecting: { count: 0, rows: [] }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      reducedHeading: hasText('This load has reduced your waste balance'),
      prnRowWithReason: hasText(
        'Row ID: 1046. A PRN was already issued for this load'
      )
    }).toStrictEqual({
      reducedHeading: true,
      prnRowWithReason: true
    })
  })

  // Defensive: the added sub-group never renders a per-row reason, even for a
  // row that arrives carrying an exclusion code. The backend zeroes an excluded
  // row's amount, so a reason-carrying row can only ever reduce the balance and
  // never reach the added group; the frontend does not rely on that and simply
  // suppresses reasons in the added group, so a stray reason can never masquerade
  // as an "added to your waste balance" explanation.
  it('suppresses any reason on an adjusted added load', async ({ server }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'REPROCESSOR_INPUT',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: {
              count: 1,
              tonnageDelta: 4,
              rows: [
                {
                  rowId: '1',
                  wasteRecordType: 'received',
                  exclusionReasons: ['PRN_ISSUED'],
                  tonnageDelta: 4
                }
              ]
            },
            nonBalanceAffecting: { count: 0, rows: [] }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      addedHeading: hasText('This load has added to your waste balance'),
      bareRow: hasText('Row ID: 1'),
      reasonAbsent: hasText('Row ID: 1. A PRN was already issued for this load')
    }).toStrictEqual({
      addedHeading: true,
      bareRow: true,
      reasonAbsent: false
    })
  })

  it('lists adjusted not-relevant loads in an accordion with worksheet and row ID only', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 1,
              rows: [
                {
                  rowId: '9',
                  wasteRecordType: 'exported',
                  exclusionReasons: [],
                  tonnageDelta: 0
                }
              ]
            }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      heading: hasText('1 change is NOT relevant to your waste balance'),
      disclosure: hasText('Show 1 load'),
      section: hasText('Exported'),
      row: hasText('Row ID: 9')
    }).toStrictEqual({
      heading: true,
      disclosure: true,
      section: true,
      row: true
    })
  })

  it('lists registered-only loads in an accordion with worksheet and row ID only', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: registeredOnlyLedger,
      processingType: 'EXPORTER_REGISTERED_ONLY',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 2,
              rows: [
                {
                  rowId: '3',
                  wasteRecordType: 'received',
                  exclusionReasons: [],
                  tonnageDelta: 0
                },
                {
                  rowId: '7',
                  wasteRecordType: 'exported',
                  exclusionReasons: [],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    const hasText = (text) => Boolean(queryByText(main, text))

    expect({
      heading: hasText('2 new loads will be recorded'),
      body: hasText('These have been added to your summary log.'),
      disclosure: hasText('Show 2 loads'),
      receivedSection: hasText('Received'),
      receivedRow: hasText('Row ID: 3'),
      exportedSection: hasText('Exported'),
      exportedRow: hasText('Row ID: 7')
    }).toStrictEqual({
      heading: true,
      body: true,
      disclosure: true,
      receivedSection: true,
      receivedRow: true,
      exportedSection: true,
      exportedRow: true
    })
  })

  it('suppresses the new-loads accordion and shows the too-many message over the cap', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: { count: 100, rows: [] }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    expect({
      disclosure: Boolean(queryByText(main, 'Show 100 loads')),
      tooMany: Boolean(
        queryByText(
          main,
          'As there are 100 or more loads, we are not able to list them all here.'
        )
      ),
      // Over the cap only the too-many message shows: there is no cautionary
      // line anywhere on the check page in v2.
      cautionaryBody: Boolean(
        queryByText(
          main,
          'These loads could be missing required summary log data that stops them from adding to your waste balance.'
        )
      )
    }).toStrictEqual({
      disclosure: false,
      tooMany: true,
      cautionaryBody: false
    })
  })

  it('suppresses the adjusted balance-affecting accordion over the cap', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: {
            balanceAffecting: { count: 100, tonnageDelta: 50, rows: [] },
            nonBalanceAffecting: { count: 0, rows: [] }
          }
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    expect({
      disclosure: Boolean(queryByText(main, 'Show 100 loads')),
      tooMany: Boolean(
        queryByText(
          main,
          'As there are 100 or more adjusted loads, we are not able to list them all here.'
        )
      )
    }).toStrictEqual({ disclosure: false, tooMany: true })
  })

  it('renders PRN_ISSUED as PRN for reprocessors and PERN for exporters', async ({
    server
  }) => {
    const prnIssuedRow = (wasteRecordType) => ({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 1,
              rows: [
                {
                  rowId: '4',
                  wasteRecordType,
                  exclusionReasons: ['PRN_ISSUED'],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      ...prnIssuedRow('received'),
      processingType: 'REPROCESSOR_INPUT'
    })
    const reprocessor = await renderMain(server)

    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      ...prnIssuedRow('exported'),
      processingType: 'EXPORTER'
    })
    const exporter = await renderMain(server)

    expect({
      reprocessor: Boolean(
        queryByText(
          reprocessor.main,
          'Row ID: 4. A PRN was already issued for this load'
        )
      ),
      exporter: Boolean(
        queryByText(
          exporter.main,
          'Row ID: 4. A PERN was already issued for this load'
        )
      )
    }).toStrictEqual({ reprocessor: true, exporter: true })
  })

  it('renders an unmapped exclusion code verbatim as the reason', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce({
      status: summaryLogStatuses.validated,
      year: 2026,
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads: {
          added: {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: {
              count: 1,
              rows: [
                {
                  rowId: '6',
                  wasteRecordType: 'exported',
                  exclusionReasons: ['SOME_FUTURE_REASON'],
                  tonnageDelta: 0
                }
              ]
            }
          },
          adjusted: ZERO_CHANGE
        },
        closedPeriodLoads: emptyPeriod()
      }
    })

    const { main } = await renderMain(server)

    // Exact-text match: the raw const is appended after the row id full stop.
    expect(queryByText(main, 'Row ID: 6. SOME_FUTURE_REASON')).not.toBeNull()
  })

  // The single source of truth for where an exclusion reason surfaces: on NEW
  // loads that will NOT add to the balance, and on ADJUSTED balance-affecting
  // loads (the added/reduced split lists every row with its reason). The other
  // two positions list Row ID alone: added.balanceAffecting is count-only with
  // no accordion, and the adjusted "not relevant" bucket lists rows plainly. The
  // richer per-position tests above prove the surrounding behaviour (the
  // direction split, the headings); this table states the visibility rule.
  const REASON_CODE = 'MISSING_REQUIRED_FIELD'
  const REASON_TEXT = 'Required summary log data is missing'

  /**
   * A validated response with one excluded row placed at a single bucket
   * position, so the assertion isolates whether that position renders the
   * reason. Balance-affecting buckets carry a non-zero tonnageDelta so the row
   * genuinely moves the balance.
   * @param {'added' | 'adjusted'} change
   * @param {'balanceAffecting' | 'nonBalanceAffecting'} bucket
   * @returns {SummaryLogStatusResponse}
   */
  const responseWithReasonAt = (change, bucket) => {
    const movesBalance = bucket === 'balanceAffecting'
    /** @type {LoadRow} */
    const row = {
      rowId: '5',
      wasteRecordType: 'exported',
      exclusionReasons: [REASON_CODE],
      tonnageDelta: movesBalance ? -1 : 0
    }
    /** @type {PeriodStatusByChange} */
    const group =
      bucket === 'balanceAffecting'
        ? {
            balanceAffecting: { count: 1, tonnageDelta: -1, rows: [row] },
            nonBalanceAffecting: { count: 0, rows: [] }
          }
        : {
            balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
            nonBalanceAffecting: { count: 1, rows: [row] }
          }
    const openPeriodLoads =
      change === 'added'
        ? { added: group, adjusted: ZERO_CHANGE }
        : { added: ZERO_CHANGE, adjusted: group }
    return {
      status: summaryLogStatuses.validated,
      year: toYear(2026),
      ledgerAccreditation: accreditedLedger,
      processingType: 'EXPORTER',
      loadsByReportingPeriod: {
        openPeriodLoads,
        closedPeriodLoads: emptyPeriod()
      }
    }
  }

  /**
   * @type {Array<{
   *   change: 'added' | 'adjusted',
   *   bucket: 'balanceAffecting' | 'nonBalanceAffecting',
   *   showsReason: boolean
   * }>}
   */
  const reasonVisibilityCases = [
    { change: 'added', bucket: 'nonBalanceAffecting', showsReason: true },
    { change: 'added', bucket: 'balanceAffecting', showsReason: false },
    { change: 'adjusted', bucket: 'balanceAffecting', showsReason: true },
    { change: 'adjusted', bucket: 'nonBalanceAffecting', showsReason: false }
  ]

  it.for(reasonVisibilityCases)(
    'surfaces the exclusion reason at the expected bucket position ($change / $bucket)',
    async ({ change, bucket, showsReason }, { server }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        responseWithReasonAt(change, bucket)
      )

      const { main } = await renderMain(server)

      expect(Boolean(queryByText(main, new RegExp(REASON_TEXT)))).toBe(
        showsReason
      )
    }
  )

  /**
   * A validated response with a single new, non-balance-affecting row of the
   * given waste record type. This is the one accordion that lists rows for
   * every processing type (registered-only sources its accordion from the same
   * bucket), so it isolates the worksheet-name and reason lookups.
   * @param {ProcessingType} processingType
   * @param {WasteRecordType} wasteRecordType
   * @param {string[]} exclusionReasons
   * @returns {SummaryLogStatusResponse}
   */
  const responseWithNewNonBalanceRow = (
    processingType,
    wasteRecordType,
    exclusionReasons
  ) => ({
    status: summaryLogStatuses.validated,
    year: toYear(2026),
    ledgerAccreditation: isRegisteredOnlyProcessingType(processingType)
      ? registeredOnlyLedger
      : accreditedLedger,
    processingType,
    loadsByReportingPeriod: {
      openPeriodLoads: {
        added: {
          balanceAffecting: { count: 0, tonnageDelta: 0, rows: [] },
          nonBalanceAffecting: {
            count: 1,
            rows: [
              { rowId: '5', wasteRecordType, exclusionReasons, tonnageDelta: 0 }
            ]
          }
        },
        adjusted: ZERO_CHANGE
      },
      closedPeriodLoads: emptyPeriod()
    }
  })

  // The single source of truth for the worksheet (tab) name shown in each load
  // row, keyed by processing type and waste record type. Per the design these
  // are the plain tab names with the parenthesised section numbers dropped.
  // Every combination the backend can emit is listed here; a typo in any locale
  // entry fails its row.
  /**
   * @type {Array<{
   *   processingType: ProcessingType,
   *   wasteRecordType: WasteRecordType,
   *   worksheetName: string
   * }>}
   */
  const worksheetNameCases = [
    {
      processingType: 'REPROCESSOR_INPUT',
      wasteRecordType: 'received',
      worksheetName: 'Received'
    },
    {
      processingType: 'REPROCESSOR_INPUT',
      wasteRecordType: 'processed',
      worksheetName: 'Reprocessed'
    },
    {
      processingType: 'REPROCESSOR_INPUT',
      wasteRecordType: 'sentOn',
      worksheetName: 'Sent on'
    },
    {
      processingType: 'REPROCESSOR_OUTPUT',
      wasteRecordType: 'received',
      worksheetName: 'Received'
    },
    {
      processingType: 'REPROCESSOR_OUTPUT',
      wasteRecordType: 'processed',
      worksheetName: 'Reprocessed'
    },
    {
      processingType: 'REPROCESSOR_OUTPUT',
      wasteRecordType: 'sentOn',
      worksheetName: 'Sent on'
    },
    {
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      worksheetName: 'Exported'
    },
    {
      processingType: 'EXPORTER',
      wasteRecordType: 'sentOn',
      worksheetName: 'Sent on'
    },
    {
      processingType: 'REPROCESSOR_REGISTERED_ONLY',
      wasteRecordType: 'received',
      worksheetName: 'Received'
    },
    {
      processingType: 'REPROCESSOR_REGISTERED_ONLY',
      wasteRecordType: 'sentOn',
      worksheetName: 'Sent on'
    },
    {
      processingType: 'EXPORTER_REGISTERED_ONLY',
      wasteRecordType: 'received',
      worksheetName: 'Received'
    },
    {
      processingType: 'EXPORTER_REGISTERED_ONLY',
      wasteRecordType: 'exported',
      worksheetName: 'Exported'
    },
    {
      processingType: 'EXPORTER_REGISTERED_ONLY',
      wasteRecordType: 'sentOn',
      worksheetName: 'Sent on'
    }
  ]

  it.for(worksheetNameCases)(
    'renders the worksheet name for $processingType / $wasteRecordType',
    async ({ processingType, wasteRecordType, worksheetName }, { server }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        responseWithNewNonBalanceRow(processingType, wasteRecordType, [])
      )

      const { main } = await renderMain(server)

      // The worksheet name renders as the section label (a <dt>) the row sits
      // under; a wrong string in any locale entry fails its row.
      expect(queryByText(main, worksheetName)).not.toBeNull()
    }
  )

  // The single source of truth for the exclusion-reason display strings. Every
  // CLASSIFICATION_REASON code the frontend can receive maps to one string;
  // PRN_ISSUED renders as PRN for reprocessors and PERN for exporters, and any
  // unmapped code falls back to the raw code so a new backend reason still
  // surfaces something. Reasons surface only on new non-balance-affecting rows
  // (see the visibility table above), so that is where this asserts them.
  /**
   * @type {Array<{
   *   code: string,
   *   processingType: ProcessingType,
   *   wasteRecordType: WasteRecordType,
   *   expectedBullet: string
   * }>}
   */
  const reasonTextCases = [
    {
      code: 'MISSING_REQUIRED_FIELD',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet: 'Row ID: 5. Required summary log data is missing'
    },
    {
      code: 'PRODUCT_WEIGHT_NOT_ADDED',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet: 'Row ID: 5. Product weight is missing'
    },
    {
      code: 'ORS_NOT_APPROVED',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet:
        'Row ID: 5. The overseas reprocessing site was not approved at the date of export'
    },
    {
      code: 'ORS_NOT_FOUND',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet:
        'Row ID: 5. The OSR_ID has no matching overseas site registration'
    },
    {
      code: 'PRN_ISSUED',
      processingType: 'REPROCESSOR_INPUT',
      wasteRecordType: 'received',
      expectedBullet: 'Row ID: 5. A PRN was already issued for this load'
    },
    {
      code: 'PRN_ISSUED',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet: 'Row ID: 5. A PERN was already issued for this load'
    },
    {
      code: 'WASTE_REFUSED',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet:
        'Row ID: 5. The waste was refused by the recipient destination'
    },
    {
      code: 'WASTE_STOPPED',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet:
        'Row ID: 5. The waste was stopped during the course of export'
    },
    {
      code: 'OUTSIDE_ACCREDITATION_PERIOD',
      processingType: 'EXPORTER',
      wasteRecordType: 'exported',
      expectedBullet:
        'Row ID: 5. The load date is outside of the accreditation period, ' +
        'or the accreditation was suspended or cancelled for that date'
    }
  ]

  it.for(reasonTextCases)(
    'renders the $code reason for a $processingType row',
    async (
      { code, processingType, wasteRecordType, expectedBullet },
      { server }
    ) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce(
        responseWithNewNonBalanceRow(processingType, wasteRecordType, [code])
      )

      const { main } = await renderMain(server)

      expect(queryByText(main, expectedBullet)).not.toBeNull()
    }
  )

  // Refused and stopped are sibling Yes/No columns on the same row, so unlike
  // most reason pairs they can plausibly both apply to one load.
  it('joins the refused and stopped reasons on a row carrying both', async ({
    server
  }) => {
    mockFetchSummaryLogStatus.mockResolvedValueOnce(
      responseWithNewNonBalanceRow('EXPORTER', 'exported', [
        'WASTE_REFUSED',
        'WASTE_STOPPED'
      ])
    )

    const { main } = await renderMain(server)

    expect(
      queryByText(
        main,
        'Row ID: 5. The waste was refused by the recipient destination, ' +
          'The waste was stopped during the course of export'
      )
    ).not.toBeNull()
  })

  describe('closed-period adjustments "Important" banner', () => {
    const BANNER_BODY =
      "If you upload this summary log, you'll need to create a new report " +
      'for any relevant period and an approved person from your business ' +
      'will need to resubmit it to your regulator.'

    const closedAdjustmentRows = () => ({
      added: ZERO_CHANGE,
      adjusted: {
        balanceAffecting: { count: 2, tonnageDelta: -4, rows: [] },
        nonBalanceAffecting: { count: 0, rows: [] }
      }
    })

    const periodWithClosedAdjustment = () => ({
      openPeriodLoads: emptyPeriod(),
      closedPeriodLoads: closedAdjustmentRows(),
      periodsRequiringResubmission: [
        { year: toYear(2025), cadence: CADENCE.MONTHLY, period: 1 }
      ]
    })

    it('shows the Important banner when a closed period requires resubmission', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2026,
        ledgerAccreditation: accreditedLedger,
        processingType: 'EXPORTER',
        loadsByReportingPeriod: periodWithClosedAdjustment()
      })

      const { main } = await renderMain(server)

      expect(queryByText(main, BANNER_BODY)).not.toBeNull()
    })

    it('hides the Important banner when no closed period is touched', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2026,
        ledgerAccreditation: accreditedLedger,
        processingType: 'EXPORTER',
        loadsByReportingPeriod: {
          openPeriodLoads: {
            added: {
              balanceAffecting: { count: 1, tonnageDelta: 2, rows: [] },
              nonBalanceAffecting: { count: 0, rows: [] }
            },
            adjusted: ZERO_CHANGE
          },
          closedPeriodLoads: emptyPeriod()
        }
      })

      const { main } = await renderMain(server)

      expect(queryByText(main, BANNER_BODY)).toBeNull()
    })

    it('hides the banner but keeps closed-period detail when figures are unchanged', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2026,
        ledgerAccreditation: accreditedLedger,
        processingType: 'EXPORTER',
        loadsByReportingPeriod: {
          openPeriodLoads: emptyPeriod(),
          closedPeriodLoads: closedAdjustmentRows(),
          periodsRequiringResubmission: []
        }
      })

      const { main } = await renderMain(server)

      expect(queryByText(main, BANNER_BODY)).toBeNull()
      expect(
        queryByRole(main, 'heading', { name: 'Closed periods: adjusted loads' })
      ).not.toBeNull()
      expect(
        queryByText(
          main,
          'The adjusted loads will remove 4.00 tonnes from your waste balance.'
        )
      ).not.toBeNull()
    })

    it('shows the banner from closed-period counts when the backend omits periodsRequiringResubmission', async ({
      server
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2026,
        ledgerAccreditation: accreditedLedger,
        processingType: 'EXPORTER',
        loadsByReportingPeriod: {
          openPeriodLoads: emptyPeriod(),
          closedPeriodLoads: closedAdjustmentRows()
        }
      })

      const { main } = await renderMain(server)

      expect(queryByText(main, BANNER_BODY)).not.toBeNull()
    })
  })

  describe('adjusted rows linked from a later-year summary log', () => {
    const LINKED_ROW_MESSAGE =
      'Row ID: 2. This row is linked to row 7 in your 2027 summary log and the change you made could affect your 2027 waste balance or reports the next time you upload your 2027 log.'

    const affectedLaterYearRows = {
      year: 2027,
      count: 1,
      rows: [
        {
          wasteRecordType: /** @type {const} */ ('exported'),
          rowId: '7',
          link: { rowId: '2' }
        }
      ]
    }

    const adjustedRow = (overrides = {}) => ({
      rowId: '2',
      wasteRecordType: 'exported',
      exclusionReasons: [],
      tonnageDelta: 3,
      ...overrides
    })

    const balanceAffecting = (row) => ({
      ...ZERO_CHANGE,
      balanceAffecting: {
        count: 1,
        tonnageDelta: row.tonnageDelta,
        rows: [row]
      }
    })

    const nonBalanceAffecting = (row) => ({
      ...ZERO_CHANGE,
      nonBalanceAffecting: { count: 1, rows: [row] }
    })

    const withAdjusted = (adjusted) => ({ added: ZERO_CHANGE, adjusted })

    const givenCheckPage = ({
      openPeriodLoads = emptyPeriod(),
      closedPeriodLoads = emptyPeriod(),
      ...overrides
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2026,
        ledgerAccreditation: accreditedLedger,
        processingType: 'EXPORTER',
        loadsByReportingPeriod: { openPeriodLoads, closedPeriodLoads },
        affectedLaterYearRows,
        ...overrides
      })
    }

    const rowBullets = (main) =>
      [...main.querySelectorAll('li')]
        .map((li) => li.textContent.replaceAll(/\s+/g, ' ').trim())
        .filter((text) => text.startsWith('Row ID'))

    it.for([
      {
        bucket: 'an open period load that added to the waste balance',
        openPeriodLoads: withAdjusted(balanceAffecting(adjustedRow()))
      },
      {
        bucket: 'an open period load not relevant to the waste balance',
        openPeriodLoads: withAdjusted(
          nonBalanceAffecting(adjustedRow({ tonnageDelta: 0 }))
        )
      },
      {
        bucket: 'a closed period load',
        closedPeriodLoads: withAdjusted(balanceAffecting(adjustedRow()))
      }
    ])(
      'shows the linked-row message on the row for $bucket',
      async ({ bucket: _, ...loads }, { server }) => {
        givenCheckPage(loads)

        const { main } = await renderMain(server)

        expect(rowBullets(main)).toStrictEqual([LINKED_ROW_MESSAGE])
      }
    )

    it('appends the linked-row message to the exclusion reason', async ({
      server
    }) => {
      givenCheckPage({
        openPeriodLoads: withAdjusted(
          balanceAffecting(
            adjustedRow({
              exclusionReasons: ['MISSING_REQUIRED_FIELD'],
              tonnageDelta: -3
            })
          )
        )
      })

      const { main } = await renderMain(server)

      expect({
        disclosure: Boolean(queryByText(main, 'Show 1 load')),
        bullets: rowBullets(main)
      }).toStrictEqual({
        disclosure: true,
        bullets: [
          'Row ID: 2. Required summary log data is missing. This row is linked to row 7 in your 2027 summary log and the change you made could affect your 2027 waste balance or reports the next time you upload your 2027 log.'
        ]
      })
    })

    it('leaves out the waste balance for a registered-only exporter', async ({
      server
    }) => {
      givenCheckPage({
        ledgerAccreditation: registeredOnlyLedger,
        processingType: 'EXPORTER_REGISTERED_ONLY',
        openPeriodLoads: withAdjusted(
          nonBalanceAffecting(adjustedRow({ tonnageDelta: 0 }))
        )
      })

      const { main } = await renderMain(server)

      expect(rowBullets(main)).toStrictEqual([
        'Row ID: 2. This row is linked to row 7 in your 2027 summary log and the change you made could affect your 2027 reports the next time you upload your 2027 log.'
      ])
    })

    it.for([
      {
        scenario: 'a row with the same ID on a different worksheet',
        row: adjustedRow({ wasteRecordType: 'sentOn' }),
        linked: affectedLaterYearRows
      },
      {
        scenario: 'every row when no later-year rows are affected',
        row: adjustedRow(),
        linked: { year: 2027, count: 0, rows: [] }
      }
    ])(
      'lists $scenario by bare row ID',
      async ({ row, linked }, { server }) => {
        givenCheckPage({
          openPeriodLoads: withAdjusted(balanceAffecting(row)),
          affectedLaterYearRows: linked
        })

        const { main } = await renderMain(server)

        expect(rowBullets(main)).toStrictEqual(['Row ID: 2'])
      }
    )
  })

  describe('rows that correct a 2026 row after the correction deadline', () => {
    const CORRECTION =
      "The 'Did waste pass through an interim site' data is different from that in row 1500 of your 2026 summary log. Your 2027 data will be used because your 2026 log is now closed."

    const previousYearCorrectionsAfterDeadline = {
      previousYear: 2026,
      count: 1,
      rows: [
        {
          wasteRecordType: /** @type {const} */ ('exported'),
          rowId: '1001',
          previousYearRowId: '1500',
          fields: [{ field: 'DID_WASTE_PASS_THROUGH_AN_INTERIM_SITE' }]
        }
      ]
    }

    const loadRow = (overrides = {}) => ({
      rowId: '1001',
      wasteRecordType: 'exported',
      exclusionReasons: [],
      tonnageDelta: 3,
      ...overrides
    })

    const balanceAffecting = (rows) => ({
      ...ZERO_CHANGE,
      balanceAffecting: {
        count: rows.length,
        tonnageDelta: rows.reduce((sum, row) => sum + row.tonnageDelta, 0),
        rows
      }
    })

    const nonBalanceAffecting = (rows) => ({
      ...ZERO_CHANGE,
      nonBalanceAffecting: { count: rows.length, rows }
    })

    const givenCheckPage = ({
      openPeriodLoads = emptyPeriod(),
      closedPeriodLoads = emptyPeriod(),
      ...overrides
    }) => {
      mockFetchSummaryLogStatus.mockResolvedValueOnce({
        status: summaryLogStatuses.validated,
        year: 2027,
        ledgerAccreditation: accreditedLedger,
        processingType: 'EXPORTER',
        loadsByReportingPeriod: { openPeriodLoads, closedPeriodLoads },
        previousYearCorrectionsAfterDeadline,
        ...overrides
      })
    }

    const rowBullets = (main) =>
      [...main.querySelectorAll('li')]
        .map((li) => li.textContent.replaceAll(/\s+/g, ' ').trim())
        .filter((text) => text.startsWith('Row ID'))

    it.for([
      {
        bucket: 'an adjusted open period load that added to the waste balance',
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: balanceAffecting([loadRow()])
        }
      },
      {
        bucket: 'an adjusted open period load that reduced the waste balance',
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: balanceAffecting([loadRow({ tonnageDelta: -3 })])
        }
      },
      {
        bucket: 'an adjustment not relevant to the waste balance',
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: nonBalanceAffecting([loadRow({ tonnageDelta: 0 })])
        }
      },
      {
        bucket: 'a new load that will not add to the waste balance',
        openPeriodLoads: {
          added: nonBalanceAffecting([loadRow({ tonnageDelta: 0 })]),
          adjusted: ZERO_CHANGE
        }
      },
      {
        bucket: 'an adjusted closed period load',
        closedPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: balanceAffecting([loadRow()])
        }
      }
    ])(
      'shows the correction on the row for $bucket',
      async ({ bucket: _, ...loads }, { server }) => {
        givenCheckPage(loads)

        const { main } = await renderMain(server)

        expect(rowBullets(main)).toStrictEqual([`Row ID: 1001. ${CORRECTION}`])
      }
    )

    it('lists only the corrected new loads that add to the waste balance, then says why the others are not shown', async ({
      server
    }) => {
      givenCheckPage({
        openPeriodLoads: {
          added: balanceAffecting([
            loadRow(),
            loadRow({ rowId: '1002' }),
            loadRow({ rowId: '1003' })
          ]),
          adjusted: ZERO_CHANGE
        }
      })

      const { main } = await renderMain(server)

      expect({
        disclosure: Boolean(queryByText(main, 'Show 1 load')),
        bullets: rowBullets(main),
        others: Boolean(
          queryByText(
            main,
            'The other 2 loads are not shown as they include all the required summary log data without any issues.'
          )
        ),
        allData: Boolean(
          queryByText(
            main,
            'The loads include all the required summary log data.'
          )
        )
      }).toStrictEqual({
        disclosure: true,
        bullets: [`Row ID: 1001. ${CORRECTION}`],
        others: true,
        allData: false
      })
    })

    it('says the new loads are too many to list, rather than listing some corrections, when there are 100 or more', async ({
      server
    }) => {
      const rows = Array.from({ length: 100 }, (_, index) =>
        loadRow({ rowId: String(1001 + index) })
      )
      const firstHundredOf150 = balanceAffecting(rows)
      givenCheckPage({
        openPeriodLoads: {
          added: {
            ...firstHundredOf150,
            balanceAffecting: {
              ...firstHundredOf150.balanceAffecting,
              count: 150
            }
          },
          adjusted: ZERO_CHANGE
        }
      })

      const { main } = await renderMain(server)

      expect({
        tooMany: Boolean(
          queryByText(
            main,
            'As there are 100 or more loads, we are not able to list them all here.'
          )
        ),
        bullets: rowBullets(main),
        others: main.textContent.includes('not shown as')
      }).toStrictEqual({ tooMany: true, bullets: [], others: false })
    })

    it('runs the correction and the later-year link on one row as separate sentences', async ({
      server
    }) => {
      givenCheckPage({
        openPeriodLoads: {
          added: ZERO_CHANGE,
          adjusted: balanceAffecting([loadRow()])
        },
        affectedLaterYearRows: {
          year: 2028,
          count: 1,
          rows: [
            {
              wasteRecordType: 'exported',
              rowId: '7',
              link: { rowId: '1001' }
            }
          ]
        }
      })

      const { main } = await renderMain(server)

      expect(rowBullets(main)).toStrictEqual([
        `Row ID: 1001. ${CORRECTION} This row is linked to row 7 in your 2028 summary log and the change you made could affect your 2028 waste balance or reports the next time you upload your 2028 log.`
      ])
    })

    it('says the one other new load is not shown', async ({ server }) => {
      givenCheckPage({
        openPeriodLoads: {
          added: balanceAffecting([loadRow(), loadRow({ rowId: '1002' })]),
          adjusted: ZERO_CHANGE
        }
      })

      const { main } = await renderMain(server)

      expect(
        queryByText(
          main,
          'The other load is not shown as it includes all the required summary log data without any issues.'
        )
      ).not.toBeNull()
    })

    it('lists the only new load with no line about others', async ({
      server
    }) => {
      givenCheckPage({
        openPeriodLoads: {
          added: balanceAffecting([loadRow()]),
          adjusted: ZERO_CHANGE
        }
      })

      const { main } = await renderMain(server)

      expect({
        bullets: rowBullets(main),
        others: main.textContent.includes('not shown as')
      }).toStrictEqual({
        bullets: [`Row ID: 1001. ${CORRECTION}`],
        others: false
      })
    })

    it('keeps the all-data line when no new load is corrected', async ({
      server
    }) => {
      givenCheckPage({
        openPeriodLoads: {
          added: balanceAffecting([loadRow({ rowId: '1002' })]),
          adjusted: ZERO_CHANGE
        }
      })

      const { main } = await renderMain(server)

      expect({
        bullets: rowBullets(main),
        allData: Boolean(
          queryByText(
            main,
            'The loads include all the required summary log data.'
          )
        )
      }).toStrictEqual({ bullets: [], allData: true })
    })

    it('shows only the exclusion reason on a corrected row left out for another reason', async ({
      server
    }) => {
      givenCheckPage({
        openPeriodLoads: {
          added: nonBalanceAffecting([
            loadRow({ tonnageDelta: 0, exclusionReasons: ['WASTE_REFUSED'] })
          ]),
          adjusted: ZERO_CHANGE
        }
      })

      const { main } = await renderMain(server)

      expect(rowBullets(main)).toStrictEqual([
        'Row ID: 1001. The waste was refused by the recipient destination'
      ])
    })

    it.for([
      {
        scenario: 'a row with the same ID on a different worksheet',
        row: loadRow({ wasteRecordType: 'sentOn', tonnageDelta: 0 }),
        corrections: previousYearCorrectionsAfterDeadline
      },
      {
        scenario: 'every row when the log corrects no 2026 row',
        row: loadRow({ tonnageDelta: 0 }),
        corrections: { previousYear: 2026, count: 0, rows: [] }
      },
      {
        scenario: 'every row of a log stored before corrections were listed',
        row: loadRow({ tonnageDelta: 0 }),
        corrections: undefined
      }
    ])(
      'lists $scenario without a correction',
      async ({ row, corrections }, { server }) => {
        givenCheckPage({
          openPeriodLoads: {
            added: ZERO_CHANGE,
            adjusted: nonBalanceAffecting([row])
          },
          previousYearCorrectionsAfterDeadline: corrections
        })

        const { main } = await renderMain(server)

        expect(rowBullets(main)).toStrictEqual(['Row ID: 1001'])
      }
    )
  })
})

describe('once the upload window has closed', () => {
  const registrationPath =
    '/organisations/500118/registrations/R26ER5001180041PL'
  const url = `${registrationPath}/summary-logs/789`

  beforeEach(() => {
    mockInitiateSummaryLogUpload
      .mockReset()
      .mockRejectedValue(uploadsClosedRefusal())
  })

  it.for(['invalid', 'rejected', 'validation_failed', 'submission_failed'])(
    'shows the closed page for a summary log in status %s once its re-upload is refused',
    async (status, { server }) => {
      mockFetchSummaryLogStatus
        .mockReset()
        .mockResolvedValue(failedStatus({ status }))

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)

      const main = getByRole(new JSDOM(result).window.document.body, 'main')

      expect(getByRole(main, 'heading', { level: 1 }).textContent.trim()).toBe(
        'You can no longer upload a 2026 summary log'
      )
      expect(
        getByText(
          main,
          'The 2026 upload window has closed. You can no longer record packaging waste or adjust data for 2026.'
        )
      ).toBeDefined()
      expect(
        getByRole(main, 'link', { name: 'Return to home' }).getAttribute('href')
      ).toBe(`${registrationPath}/2026`)
    }
  )

  it('shows the failures to a session that cannot write, starting no re-upload', async ({
    server
  }) => {
    mockFetchSummaryLogStatus
      .mockReset()
      .mockResolvedValue(failedStatus({ status: 'invalid' }))

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url,
      auth: buildMockAuth({
        provider: OIDC_ENTRA_ID,
        idToken: 'test-id-token',
        ...sessionIdentity(IDENTITIES.regulator)
      })
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(
      getByRole(
        getByRole(new JSDOM(result).window.document.body, 'main'),
        'heading',
        { level: 1 }
      ).textContent.trim()
    ).toBe('Your summary log cannot be uploaded')
    expect(mockInitiateSummaryLogUpload).not.toHaveBeenCalled()
  })
})
