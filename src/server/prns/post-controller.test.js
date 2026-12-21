import { toYear } from '#server/common/helpers/year.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import {
  buildAccreditationView,
  buildRegistrationView,
  buildRegistrationWithAccreditation
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { beforeEach, it } from '#vite/fixtures/server.js'
import {
  answersPrnWindowsOpen,
  issuingWindowClosedRefusal
} from '#server/common/test-helpers/prn-issuing-window.js'
import { declarationsClosedRefusal } from '#server/common/test-helpers/december-waste-declaration-window.js'
import Boom from '@hapi/boom'
import { getByRole, getByText } from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, vi } from 'vitest'

/**
 * @import { ServerInjectOptions } from '@hapi/hapi'
 * @import { PackagingRecyclingNote } from './helpers/prn-resource.js'
 */

vi.mock(
  import('#server/common/helpers/organisations/fetch-registration-with-accreditation.js')
)
vi.mock(import('./helpers/fetch-prn-waste-balance.js'))
vi.mock(import('./helpers/create-prn.js'))
vi.mock(import('./helpers/fetch-december-prn-eligibility.js'))

const { requestedRegistrationYears } = vi.hoisted(() => ({
  requestedRegistrationYears: vi.fn()
}))

vi.mock(
  import('#server/common/helpers/waste-organisations/inmemory-adapter.js'),
  async (importOriginal) => {
    const { createInMemoryWasteOrganisationsService } = await importOriginal()
    return {
      createInMemoryWasteOrganisationsService: (initialOrganisations) => {
        const service =
          createInMemoryWasteOrganisationsService(initialOrganisations)
        return {
          getOrganisations: (registrationYear) => {
            requestedRegistrationYears(registrationYear)
            return service.getOrganisations(registrationYear)
          }
        }
      }
    }
  }
)

const { createPrn } = await import('./helpers/create-prn.js')
const { fetchPrnWasteBalance } =
  await import('./helpers/fetch-prn-waste-balance.js')
const { fetchDecemberPrnEligibility } =
  await import('./helpers/fetch-december-prn-eligibility.js')

const mockAuth = /** @type {ServerInjectOptions['auth']} */ (
  /** @type {unknown} */ (buildMockAuth())
)

const fixtureReprocessor = buildRegistrationWithAccreditation({
  organisation: { name: 'Reprocessor Organisation' },
  registration: buildRegistrationView({
    wasteProcessingType: 'reprocessor',
    reprocessingType: 'input',
    site: { address: { fullAddress: 'Reprocessing Site' } }
  }),
  accreditation: buildAccreditationView({
    accreditationNumber: toAccreditationNumber('ACC-001')
  })
})

const fixtureExporter = buildRegistrationWithAccreditation({
  organisation: { name: 'Exporter Organisation' },
  accreditation: buildAccreditationView({
    accreditationNumber: toAccreditationNumber('ACC-001')
  })
})

const keys = {
  organisationNumber: toOrganisationNumber('500123'),
  registrationNumber: toRegistrationNumber('R26EN0000000001PL'),
  year: toYear(2026)
}
const prnsBase =
  '/organisations/500123/registrations/R26EN0000000001PL/accreditations/2026/packaging-recycling-notes'
const url = `${prnsBase}/create`

const validPayload = {
  tonnage: '100',
  recipient: 'dd793573-b218-47a7-be85-1c777ca0d0d8',
  notes: 'Test notes',
  wasteProcessingType: 'reprocessor-input'
}

describe('#postCreatePrnController', () => {
  beforeEach(({ msw }) => {
    answersPrnWindowsOpen(msw)
    vi.clearAllMocks()
    vi.mocked(fetchRequiredAccreditation).mockResolvedValue(fixtureReprocessor)
    vi.mocked(fetchDecemberPrnEligibility).mockResolvedValue({
      mode: 'none'
    })
  })

  describe('request handling', () => {
    describe('csrf protection', () => {
      it('should reject POST request without CSRF token', async ({
        server
      }) => {
        const { statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          payload: validPayload
        })

        expect(statusCode).toBe(statusCodes.forbidden)
      })
    })

    describe('with valid payload', () => {
      it('creates PRN draft and redirects to check page', async ({
        server
      }) => {
        vi.mocked(createPrn).mockResolvedValue(
          /** @type {PackagingRecyclingNote} */ (
            /** @type {unknown} */ ({
              id: 'prn-789',
              tonnage: 100,
              material: 'plastic',
              status: 'draft',
              wasteProcessingType: 'reprocessor',
              processToBeUsed: 'R3',
              isDecemberWaste: false
            })
          )
        )

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, crumb }
        })

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(`${prnsBase}/prn-789/view`)
      })

      it('calls createPrn with correct parameters', async ({ server }) => {
        vi.mocked(createPrn).mockResolvedValue(
          /** @type {PackagingRecyclingNote} */ (
            /** @type {unknown} */ ({
              id: 'prn-789',
              tonnage: 100,
              material: 'plastic',
              status: 'draft',
              wasteProcessingType: 'reprocessor',
              processToBeUsed: 'R3',
              isDecemberWaste: false
            })
          )
        )

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, crumb }
        })

        expect(createPrn).toHaveBeenCalledWith(
          keys,
          {
            issuedToOrganisation: {
              id: validPayload.recipient,
              name: 'Bigco Packaging Ltd',
              tradingName: null,
              registrationType: 'LARGE_PRODUCER'
            },
            tonnage: 100,
            notes: 'Test notes',
            isDecemberWaste: false
          },
          'mock-backend-token'
        )
      })

      describe('in January of the following year', () => {
        beforeEach(() => {
          vi.useFakeTimers({ toFake: ['Date'] })
          vi.setSystemTime(new Date('2027-01-05T10:00:00Z'))
        })

        afterEach(() => {
          vi.useRealTimers()
        })

        it('looks up the recipient among organisations registered for the accreditation year in the route', async ({
          server
        }) => {
          vi.mocked(createPrn).mockResolvedValue(
            /** @type {PackagingRecyclingNote} */ (
              /** @type {unknown} */ ({ id: 'prn-789', isDecemberWaste: false })
            )
          )
          const { cookie, crumb } = await getCsrfToken(server, url, {
            auth: mockAuth
          })
          requestedRegistrationYears.mockClear()

          await server.inject({
            method: 'POST',
            url,
            auth: mockAuth,
            headers: { cookie },
            payload: { ...validPayload, crumb }
          })

          expect(requestedRegistrationYears).toHaveBeenCalledExactlyOnceWith(
            toYear(2026)
          )
        })
      })

      it('omits notes when notes is empty', async ({ server }) => {
        vi.mocked(createPrn).mockResolvedValue(
          /** @type {PackagingRecyclingNote} */ (
            /** @type {unknown} */ ({
              id: 'prn-789',
              tonnage: 100,
              material: 'plastic',
              status: 'draft',
              wasteProcessingType: 'reprocessor',
              processToBeUsed: 'R3',
              isDecemberWaste: false
            })
          )
        )

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, notes: '', crumb }
        })

        expect(createPrn).toHaveBeenCalledWith(
          keys,
          expect.objectContaining({
            notes: undefined
          }),
          'mock-backend-token'
        )
      })

      it('should re-render form with inline error when recipient not in organisations list', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const unknownRecipient = 'unknown-recipient-id'

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, recipient: unknownRecipient, crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(createPrn).not.toHaveBeenCalled()

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        // Error summary should be displayed
        const errorSummary = main.querySelector('.govuk-error-summary')
        expect(
          getByText(
            errorSummary,
            'Select a valid packaging producer or compliance scheme'
          )
        ).toBeDefined()

        // Inline error against recipient field
        const inlineError = body.querySelector('#recipient-error')
        expect(inlineError.textContent).toContain(
          'Select a valid packaging producer or compliance scheme'
        )
      })
    })

    it('is not found for a year the service does not answer for, even with a payload it would reject', async ({
      server
    }) => {
      const { cookie, crumb } = await getCsrfToken(server, url, {
        auth: mockAuth
      })

      const { statusCode } = await server.inject({
        method: 'POST',
        url: url.replace('/accreditations/2026/', '/accreditations/2023/'),
        auth: mockAuth,
        headers: { cookie },
        payload: { ...validPayload, tonnage: '', crumb }
      })

      expect(statusCode).toBe(statusCodes.notFound)
      expect(createPrn).not.toHaveBeenCalled()
    })

    describe('with invalid payload', () => {
      describe('in January of the following year', () => {
        beforeEach(() => {
          vi.useFakeTimers({ toFake: ['Date'] })
          vi.setSystemTime(new Date('2027-01-05T10:00:00Z'))
        })

        afterEach(() => {
          vi.useRealTimers()
        })

        it('lists recipients registered for the accreditation year in the route when the form is re-shown', async ({
          server
        }) => {
          const { cookie, crumb } = await getCsrfToken(server, url, {
            auth: mockAuth
          })
          requestedRegistrationYears.mockClear()

          await server.inject({
            method: 'POST',
            url,
            auth: mockAuth,
            headers: { cookie },
            payload: { ...validPayload, tonnage: '', crumb }
          })

          expect(requestedRegistrationYears).toHaveBeenCalledExactlyOnceWith(
            toYear(2026)
          )
        })
      })

      it('shows "Enter PRN tonnage as a whole number" when tonnage is empty', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '', crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(errorSummary, 'Enter PRN tonnage as a whole number')
        ).toBeDefined()
      })

      it('shows "Enter PRN tonnage as a whole number" when tonnage is not a number', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: 'abc', crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(errorSummary, 'Enter PRN tonnage as a whole number')
        ).toBeDefined()
      })

      it('shows "Enter PRN tonnage as a whole number" when tonnage is a decimal', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '1.5', crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(errorSummary, 'Enter PRN tonnage as a whole number')
        ).toBeDefined()
      })

      it('shows "Enter PRN tonnage as a whole number greater than zero" when tonnage is zero', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '0', crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(
            errorSummary,
            'Enter PRN tonnage as a whole number greater than zero'
          )
        ).toBeDefined()
      })

      it('shows "Enter a packaging producer or compliance scheme" when recipient is missing', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, recipient: '', crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(
            errorSummary,
            'Enter a packaging producer or compliance scheme'
          )
        ).toBeDefined()
      })

      it('shows "Enter a maximum of 200 characters" when notes are too long', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, notes: 'x'.repeat(201), crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(errorSummary, 'Enter a maximum of 200 characters')
        ).toBeDefined()
      })

      it('shows PERN-specific tonnage error for exporter registrations', async ({
        server
      }) => {
        vi.mocked(fetchRequiredAccreditation).mockResolvedValue(fixtureExporter)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: {
            ...validPayload,
            tonnage: '',
            wasteProcessingType: 'exporter',
            crumb
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const errorSummary = body.querySelector('.govuk-error-summary')

        expect(
          getByText(errorSummary, 'Enter PERN tonnage as a whole number')
        ).toBeDefined()
      })

      it('shows tonnage error inline next to the field', async ({ server }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '', crumb }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const inlineError = body.querySelector('#tonnage-error')

        expect(inlineError.textContent).toContain(
          'Enter PRN tonnage as a whole number'
        )
      })

      it('preserves form values on validation error', async ({ server }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '', crumb }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const notesField = getByRole(main, 'textbox', { name: /notes/i })

        expect(notesField.value).toBe('Test notes')
      })

      it('should preserve recipient selection on validation error', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '', crumb }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const selectedOption = body.querySelector('#recipient option[selected]')

        expect(selectedOption.value).toBe(validPayload.recipient)
      })
    })

    describe('waste balance on error', () => {
      beforeEach(() => {
        vi.mocked(fetchRequiredAccreditation).mockResolvedValue(
          fixtureReprocessor
        )
        vi.mocked(fetchPrnWasteBalance).mockResolvedValue({
          amount: 1000,
          availableAmount: 500
        })
      })

      it('should display waste balance hint when form fails schema validation', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '', crumb }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        // Validation error should be displayed
        const errorSummary = main.querySelector('.govuk-error-summary')
        expect(
          getByText(errorSummary, 'Enter PRN tonnage as a whole number')
        ).toBeDefined()

        // Waste balance hint should still be visible
        const insetText = main.querySelector('.govuk-inset-text')
        expect(insetText).not.toBeNull()
        expect(insetText.textContent).toContain('500.00')
        expect(insetText.textContent).toContain('PRNs')

        // Back link should have correct URL
        const backLink = body.querySelector('.govuk-back-link')
        expect(backLink.getAttribute('href')).toBe(
          '/organisations/500123/registrations/R26EN0000000001PL/accreditations/2026'
        )
      })

      it('should display waste balance hint when recipient not found in organisations list', async ({
        server
      }) => {
        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, recipient: 'unknown-id', crumb }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        // Recipient error should be displayed
        const errorSummary = main.querySelector('.govuk-error-summary')
        expect(
          getByText(
            errorSummary,
            'Select a valid packaging producer or compliance scheme'
          )
        ).toBeDefined()

        // Waste balance hint should still be visible
        const insetText = main.querySelector('.govuk-inset-text')
        expect(insetText).not.toBeNull()
        expect(insetText.textContent).toContain('500.00')
        expect(insetText.textContent).toContain('PRNs')

        // Back link should have correct URL
        const backLink = body.querySelector('.govuk-back-link')
        expect(backLink.getAttribute('href')).toBe(
          '/organisations/500123/registrations/R26EN0000000001PL/accreditations/2026'
        )
      })
    })

    it('shows the issuing window closed page when the backend refuses the note as closed', async ({
      server
    }) => {
      vi.mocked(fetchRequiredAccreditation).mockResolvedValue(
        fixtureReprocessor
      )
      vi.mocked(createPrn).mockRejectedValue(issuingWindowClosedRefusal())

      const { cookie, crumb } = await getCsrfToken(server, url, {
        auth: mockAuth
      })

      const { statusCode, result } = await server.inject({
        method: 'POST',
        url,
        auth: mockAuth,
        headers: { cookie },
        payload: { ...validPayload, crumb }
      })

      const main = getByRole(new JSDOM(result).window.document.body, 'main')

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        getByRole(main, 'heading', {
          level: 1,
          name: 'The 2026 PRN issuing window has closed'
        })
      ).toBeDefined()
    })

    it('returns to the create page when December waste declarations have closed', async ({
      server
    }) => {
      vi.mocked(fetchRequiredAccreditation).mockResolvedValue(
        fixtureReprocessor
      )
      vi.mocked(createPrn).mockRejectedValue(declarationsClosedRefusal())

      const { cookie, crumb } = await getCsrfToken(server, url, {
        auth: mockAuth
      })

      const { statusCode, headers } = await server.inject({
        method: 'POST',
        url,
        auth: mockAuth,
        headers: { cookie },
        payload: { ...validPayload, crumb }
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(url)
    })

    describe('consume backend insufficient-balance verdict', () => {
      const insufficientBalanceMessage =
        'The tonnage you entered exceeds your available waste balance'

      beforeEach(() => {
        vi.mocked(fetchRequiredAccreditation).mockResolvedValue(
          fixtureReprocessor
        )
        vi.mocked(fetchPrnWasteBalance).mockResolvedValue({
          amount: 1000,
          availableAmount: 500
        })
      })

      it('re-renders the create form when the backend rejects with INSUFFICIENT_AVAILABLE_BALANCE', async ({
        server
      }) => {
        const boom = Boom.conflict('Insufficient available waste balance')
        boom.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        boom.output.payload.exceededBalance = 'pool'
        vi.mocked(createPrn).mockRejectedValue(boom)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '600', crumb }
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(createPrn).toHaveBeenCalledWith(
          keys,
          expect.objectContaining({ tonnage: 600 }),
          'mock-backend-token'
        )

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const errorSummary = main.querySelector('.govuk-error-summary')
        expect(
          getByText(errorSummary, insufficientBalanceMessage)
        ).toBeDefined()

        const inlineError = body.querySelector('#tonnage-error')
        expect(inlineError.textContent).toContain(insufficientBalanceMessage)
      })

      it('preserves entered values and shows the balance hint when the backend rejects', async ({
        server
      }) => {
        const boom = Boom.conflict('Insufficient available waste balance')
        boom.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        boom.output.payload.exceededBalance = 'pool'
        vi.mocked(createPrn).mockRejectedValue(boom)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '600', crumb }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(body.querySelector('#tonnage').value).toBe('600')
        const notesField = getByRole(main, 'textbox', { name: /notes/i })
        expect(notesField.value).toBe('Test notes')
        const selectedOption = body.querySelector('#recipient option[selected]')
        expect(selectedOption.value).toBe(validPayload.recipient)
        const insetText = main.querySelector('.govuk-inset-text')
        expect(insetText.textContent).toContain('500.00')
      })

      it('re-throws a conflict without the balance code, degrading to the confirm-time check', async ({
        server
      }) => {
        vi.mocked(createPrn).mockRejectedValue(
          Boom.conflict('Some other conflict')
        )

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, tonnage: '600', crumb }
        })

        expect(statusCode).toBe(statusCodes.conflict)
      })

      it('keeps the December waste answer selected on re-render, despite Joi having coerced it to a boolean', async ({
        server
      }) => {
        vi.mocked(fetchDecemberPrnEligibility).mockResolvedValue({
          mode: 'manual'
        })
        const boom = Boom.conflict('Insufficient available waste balance')
        boom.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        boom.output.payload.exceededBalance = 'pool'
        vi.mocked(createPrn).mockRejectedValue(boom)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: {
            ...validPayload,
            tonnage: '600',
            isDecemberWaste: 'true',
            crumb
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document

        expect(body.querySelector('#is-december-waste-2').checked).toBe(true)
        expect(body.querySelector('#is-december-waste').checked).toBe(false)
      })

      it('shows the December-specific message when the December pool is rejected', async ({
        server
      }) => {
        vi.mocked(fetchDecemberPrnEligibility).mockResolvedValue({
          mode: 'pool'
        })
        vi.mocked(fetchPrnWasteBalance).mockResolvedValue({
          amount: 60,
          availableAmount: 60,
          decemberAmount: 20,
          decemberAvailableAmount: 20,
          nonDecemberAvailableAmount: 40
        })
        const boom = Boom.conflict('Insufficient available waste balance')
        boom.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        boom.output.payload.exceededBalance = 'pool'
        vi.mocked(createPrn).mockRejectedValue(boom)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: {
            ...validPayload,
            tonnage: '30',
            isDecemberWaste: 'true',
            crumb
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const inlineError = body.querySelector('#tonnage-error')

        expect(inlineError.textContent).toContain(
          'exceeds your available December waste balance'
        )
      })

      it('shows the non-December-specific message when the general pool is rejected', async ({
        server
      }) => {
        vi.mocked(fetchDecemberPrnEligibility).mockResolvedValue({
          mode: 'pool'
        })
        vi.mocked(fetchPrnWasteBalance).mockResolvedValue({
          amount: 60,
          availableAmount: 60,
          decemberAmount: 50,
          decemberAvailableAmount: 50,
          nonDecemberAvailableAmount: 10
        })
        const boom = Boom.conflict('Insufficient available waste balance')
        boom.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        boom.output.payload.exceededBalance = 'pool'
        vi.mocked(createPrn).mockRejectedValue(boom)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: {
            ...validPayload,
            tonnage: '40',
            isDecemberWaste: 'false',
            crumb
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const inlineError = body.querySelector('#tonnage-error')

        expect(inlineError.textContent).toContain(
          'exceeds your available non-December waste balance'
        )
      })

      it('shows the total balance message when the backend rejects with the combined balance exceeded', async ({
        server
      }) => {
        vi.mocked(fetchDecemberPrnEligibility).mockResolvedValue({
          mode: 'pool'
        })
        vi.mocked(fetchPrnWasteBalance).mockResolvedValue({
          amount: -1,
          availableAmount: -1,
          decemberAmount: 10,
          decemberAvailableAmount: 10,
          nonDecemberAvailableAmount: -11
        })
        const boom = Boom.conflict(
          'Insufficient combined available waste balance'
        )
        boom.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        boom.output.payload.exceededBalance = 'combined'
        vi.mocked(createPrn).mockRejectedValue(boom)

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { result, statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: {
            ...validPayload,
            tonnage: '10',
            isDecemberWaste: 'true',
            crumb
          }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const { body } = new JSDOM(result).window.document
        const expected =
          'The PRN tonnage entered is more than your available total tonnage waste balance (-1.00)'

        expect(body.querySelector('#tonnage-error').textContent).toContain(
          expected
        )
        expect(
          getByText(body.querySelector('.govuk-error-summary'), expected)
        ).toBeDefined()
      })
    })

    describe('when API call fails', () => {
      it('throws error when createPrn fails', async ({ server }) => {
        vi.mocked(createPrn).mockRejectedValue(new Error('API error'))

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, crumb }
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
        expect(server.loggerMocks.error).toHaveBeenCalledWith({
          message: 'Failed to create PRN',
          error: {
            code: 'prn_create_failed',
            id: expect.any(String),
            message: 'Failed to create PRN',
            stack_trace: expect.any(String),
            type: 'Internal Server Error'
          },
          event: {
            category: 'http',
            action: 'create_prn',
            kind: 'event',
            outcome: 'failure',
            reason: 'type=Error code=unknown'
          },
          http: { response: { status_code: 500 } }
        })
      })

      it('rethrows Boom errors from createPrn', async ({ server }) => {
        vi.mocked(createPrn).mockRejectedValue(Boom.badRequest('Invalid'))

        const { cookie, crumb } = await getCsrfToken(server, url, {
          auth: mockAuth
        })

        const { statusCode } = await server.inject({
          method: 'POST',
          url,
          auth: mockAuth,
          headers: { cookie },
          payload: { ...validPayload, crumb }
        })

        expect(statusCode).toBe(statusCodes.badRequest)
      })
    })
  })
})
