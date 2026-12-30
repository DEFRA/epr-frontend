import Boom from '@hapi/boom'

import { toYear } from '#server/common/helpers/year.js'
import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import {
  buildAccreditationView,
  buildRegistrationView,
  buildRegistrationWithAccreditation
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import {
  asCreatePrnResponse,
  asPackagingRecyclingNote,
  asUpdatePrnStatusResponse,
  buildPackagingRecyclingNote
} from '#server/common/test-helpers/prn-fixtures.js'
import {
  extractCookieValues,
  mergeCookies
} from '#server/common/test-helpers/cookie-helper.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { beforeEach, it } from '#vite/fixtures/server.js'
import {
  answersPrnIssuingWindow,
  answersPrnWindowsOpen
} from '#server/common/test-helpers/prn-issuing-window.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import {
  getAllByRole,
  getByRole,
  getByText,
  queryByRole,
  queryByText
} from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, vi } from 'vitest'
import { fetchPackagingRecyclingNote } from './helpers/fetch-packaging-recycling-note.js'

vi.mock(
  import('#server/common/helpers/organisations/fetch-registration-with-accreditation.js')
)
vi.mock(
  import('#server/common/helpers/waste-balance/fetch-organisation-waste-balances.js')
)
vi.mock(import('./helpers/fetch-prn-waste-balance.js'))
vi.mock(import('./helpers/fetch-packaging-recycling-note.js'))
vi.mock(import('./helpers/create-prn.js'))
vi.mock(import('./helpers/update-prn-status.js'))
vi.mock(import('./helpers/fetch-december-prn-eligibility.js'))

vi.spyOn(metrics.journey, 'start').mockResolvedValue()
vi.spyOn(metrics.journey, 'end').mockResolvedValue()

const { createPrn } = await import('./helpers/create-prn.js')
const { updatePrnStatus } = await import('./helpers/update-prn-status.js')
const { fetchOrganisationWasteBalances } =
  await import('#server/common/helpers/waste-balance/fetch-organisation-waste-balances.js')

/**
 * @import { HapiServer } from '#server/common/hapi-types.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 */

/**
 * The organisation's balances, holding this accreditation's when given one.
 * @param {WasteBalance | null} balance
 */
const mockBalance = (balance) =>
  vi
    .mocked(fetchOrganisationWasteBalances)
    .mockResolvedValue(balance ? { 'ACC-001': balance } : {})
const { fetchDecemberPrnEligibility } =
  await import('./helpers/fetch-december-prn-eligibility.js')

const mockCredentials = buildMockAuth().credentials

const mockAuth = {
  strategy: 'session',
  credentials: mockCredentials
}

const fixtureReprocessor = buildRegistrationWithAccreditation({
  organisation: {
    name: 'Reprocessor Organisation',
    displayName: 'Reprocessor Organisation'
  },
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

const organisationNumber = toOrganisationNumber('500123')
const registrationNumber = toRegistrationNumber('R26EN0000000001PL')
const year = toYear(2026)
const keys = { organisationNumber, registrationNumber, year }
const prnId = 'prn-789'
const pernId = 'pern-123'
const createUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/create`
const viewUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${prnId}/view`
const issueUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${prnId}/issue`
const pernViewUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${pernId}/view`
const listUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes`

const validPayload = {
  tonnage: '100',
  recipient: 'producer-1',
  notes: 'Test notes',
  wasteProcessingType: 'reprocessor-input'
}

const mockPrnCreated = asCreatePrnResponse({
  id: 'prn-789',
  tonnage: 100,
  material: 'plastic',
  status: 'draft',
  wasteProcessingType: 'reprocessor-input'
})

const mockPernCreated = asCreatePrnResponse({
  id: 'pern-123',
  tonnage: 50,
  material: 'plastic',
  status: 'draft',
  wasteProcessingType: 'exporter'
})

const mockPrnStatusUpdated = asUpdatePrnStatusResponse({
  id: 'prn-789',
  tonnage: 100,
  material: 'plastic',
  status: 'awaiting_authorisation'
})

const mockPrnFromBackend = buildPackagingRecyclingNote({
  status: 'awaiting_authorisation',
  notes: 'Additional notes for this PRN',
  isDecemberWaste: true,
  obligation: { year: 2026, allowedYears: [2026, 2027] },
  issuedAt: '2026-01-16T14:30:00.000Z',
  issuedBy: { name: 'John Smith', position: 'Director' }
})

const mockPernFromBackend = buildPackagingRecyclingNote({
  id: 'pern-123',
  issuedToOrganisation: { id: 'export-1', name: 'Export Solutions Ltd' },
  tonnage: 50,
  material: 'glass',
  status: 'awaiting_acceptance',
  createdAt: '2026-01-20T14:30:00.000Z',
  issuedAt: '2026-01-21T09:00:00.000Z',
  issuedBy: { name: 'Jane Doe', position: 'Operations Manager' },
  wasteProcessingType: 'exporter'
})

describe('#viewController', () => {
  beforeEach(({ msw }) => {
    answersPrnWindowsOpen(msw)
    vi.clearAllMocks()
    vi.mocked(fetchRequiredAccreditation).mockResolvedValue(fixtureReprocessor)
    vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(mockPrnFromBackend)
    vi.mocked(createPrn).mockResolvedValue(mockPrnCreated)
    vi.mocked(updatePrnStatus).mockResolvedValue(mockPrnStatusUpdated)
    mockBalance({
      amount: 1000,
      availableAmount: 500
    })
    vi.mocked(fetchDecemberPrnEligibility).mockResolvedValue({
      mode: 'none'
    })
  })

  describe('request handling', () => {
    describe('view existing PRN (from list page)', () => {
      it('reads the note to a regulator without offering a way to change it', async ({
        server
      }) => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: buildMockAuth({
            provider: OIDC_ENTRA_ID,
            ...sessionIdentity(IDENTITIES.regulator)
          })
        })

        expect(statusCode).toBe(statusCodes.ok)

        const main = getByRole(new JSDOM(result).window.document.body, 'main')

        expect(getByText(main, /Acme Packaging Ltd/i)).toBeDefined()
        expect(main.querySelector('form')).toBeNull()
        expect(main.querySelector('button')).toBeNull()
      })

      it('displays the issuer display name on certificate page', async ({
        server
      }) => {
        vi.mocked(fetchRequiredAccreditation).mockResolvedValue(
          buildRegistrationWithAccreditation({
            ...fixtureReprocessor,
            organisation: {
              name: 'Legal Reprocessor Ltd',
              displayName: 'Reprocessor Trading'
            }
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /Reprocessor Trading/i)).toBeDefined()
        expect(body.innerHTML).not.toContain('>Legal Reprocessor Ltd<')
      })

      const issuedPrn = {
        ...mockPrnFromBackend,
        prnNumber: 'ER2625001A',
        accreditationYear: 2026,
        issuedAt: '2026-10-14T10:00:00.000Z'
      }
      const ordinary = {
        isDecemberWaste: false,
        obligation: { year: 2026, allowedYears: [2026] }
      }
      const prnInset = ['PRN number: ER2625001A', 'Year of issue: 2026']

      /**
       * The note page as a reader sees it, with the reprocessor's issued PRN as
       * the default and each case naming only what differs.
       * @param {{
       *   noteType?: 'PRN' | 'PERN',
       *   hasLogos?: boolean,
       *   inset?: string[],
       *   status?: string,
       *   meaning?: string | null,
       *   issuedBy?: string,
       *   site?: string | null,
       *   authorisedBy?: string,
       *   position?: string,
       *   dateIssued?: string,
       *   decemberWaste?: string,
       *   tonnage?: string,
       *   recipient?: string,
       *   issuerNote?: string
       * }} page
       */
      const notePage = ({
        noteType = 'PRN',
        hasLogos = true,
        inset = prnInset,
        status,
        meaning = null,
        issuedBy = 'Reprocessor Organisation',
        site = 'Reprocessing Site',
        authorisedBy = 'John Smith',
        position = 'Director',
        dateIssued = '14 October 2026',
        decemberWaste = 'Yes',
        tonnage = '100',
        recipient = 'Acme Packaging Ltd',
        issuerNote = 'Additional notes for this PRN'
      }) => ({
        title:
          noteType === 'PRN'
            ? 'Packaging waste recycling note'
            : 'Packaging waste export recycling note',
        heading:
          noteType === 'PRN'
            ? 'Packaging recycling note'
            : 'Packaging export recycling note',
        hasLogos,
        inset,
        statusTable: [
          ...(status ? [['Status', status]] : []),
          ...(meaning ? [['Status meaning', meaning]] : []),
          ['Issued by', issuedBy],
          ...(site ? [['Reprocessing site', site]] : []),
          ['Authorised by', authorisedBy],
          ['Position', position],
          ['Accreditation number', 'ACC-001']
        ],
        detailsHeading: `${noteType} details`,
        detailsTable: [
          ['Date issued', dateIssued],
          ['December waste?', decemberWaste],
          ['Material', 'Plastic'],
          ['Recycling process', 'R3'],
          ['Tonnage', tonnage],
          ['Packaging producer or compliance scheme', recipient],
          ['Issuer note', issuerNote]
        ]
      })

      /** @param {ConstructorParameters<typeof JSDOM>[0]} html */
      const readNotePage = (html) => {
        const { document } = new JSDOM(html).window
        const main = getByRole(document.body, 'main')
        const rowsOf = (list) =>
          [...list.querySelectorAll('.govuk-summary-list__row')].map((row) => [
            row.querySelector('dt').textContent.trim(),
            row.querySelector('dd').textContent.trim()
          ])
        const [statusTable, detailsTable] = main.querySelectorAll(
          '.govuk-summary-list'
        )

        return {
          title: document.title.split(' | ')[0],
          heading: getByRole(main, 'heading', { level: 1 }).textContent.trim(),
          hasLogos: main.querySelector('.epr-regulator-logos') !== null,
          inset: [
            ...main.querySelectorAll(
              '.govuk-inset-text p, .govuk-inset-text .govuk-tag'
            )
          ].map((line) => line.textContent.trim()),
          statusTable: rowsOf(statusTable),
          detailsHeading: getByRole(main, 'heading', {
            level: 2
          }).textContent.trim(),
          detailsTable: rowsOf(detailsTable)
        }
      }

      const awaitingAcceptanceMeaning =
        'The producer or compliance scheme has not yet accepted the PRN.'
      const acceptedMeaning =
        'The producer or compliance scheme accepted the PRN'
      const blueTag = 'Can be accepted towards 2026 or 2027'

      it.for([
        {
          description: 'a draft prn',
          note: {
            ...issuedPrn,
            status: 'draft',
            prnNumber: null,
            issuedAt: null,
            issuedBy: null
          },
          expected: notePage({
            hasLogos: false,
            inset: [],
            authorisedBy: '',
            position: '',
            dateIssued: ''
          })
        },
        {
          description: 'a prn awaiting authorisation, which has no number yet',
          note: {
            ...issuedPrn,
            status: 'awaiting_authorisation',
            prnNumber: null,
            issuedAt: null,
            issuedBy: null
          },
          expected: notePage({
            inset: [],
            status: 'Awaiting authorisation',
            authorisedBy: '',
            position: '',
            dateIssued: ''
          })
        },
        {
          description: 'an accepted pern',
          url: pernViewUrl,
          accreditation: fixtureExporter,
          note: {
            ...mockPernFromBackend,
            status: 'accepted',
            prnNumber: 'EX2625001A',
            issuedAt: '2026-10-14T10:00:00.000Z'
          },
          expected: notePage({
            noteType: 'PERN',
            inset: [
              'PERN number: EX2625001A',
              'Year of issue: 2026',
              'Accepted towards 2026 recycling obligations'
            ],
            status: 'Accepted',
            meaning: 'The producer or compliance scheme accepted the PERN',
            issuedBy: 'Test Organisation Ltd',
            site: null,
            authorisedBy: 'Jane Doe',
            position: 'Operations Manager',
            decemberWaste: 'No',
            tonnage: '50',
            recipient: 'Export Solutions Ltd',
            issuerNote: 'Not provided'
          })
        },
        {
          description: 'a prn awaiting acceptance',
          note: { ...issuedPrn, status: 'awaiting_acceptance', ...ordinary },
          expected: notePage({
            status: 'Awaiting acceptance',
            meaning: awaitingAcceptanceMeaning,
            decemberWaste: 'No'
          })
        },
        {
          description: 'a prn accepted in its accreditation year',
          note: { ...issuedPrn, status: 'accepted', ...ordinary },
          expected: notePage({
            inset: [...prnInset, 'Accepted towards 2026 recycling obligations'],
            status: 'Accepted',
            meaning: acceptedMeaning,
            decemberWaste: 'No'
          })
        },
        {
          description:
            'a prn issued in january against the previous accreditation year',
          note: {
            ...issuedPrn,
            status: 'accepted',
            ...ordinary,
            issuedAt: '2027-01-20T10:00:00.000Z'
          },
          expected: notePage({
            inset: [...prnInset, 'Accepted towards 2026 recycling obligations'],
            status: 'Accepted',
            meaning: acceptedMeaning,
            dateIssued: '20 January 2027',
            decemberWaste: 'No'
          })
        },
        {
          description:
            'a prn issued the same january day against the new accreditation year',
          note: {
            ...issuedPrn,
            status: 'accepted',
            ...ordinary,
            accreditationYear: 2027,
            obligation: { year: 2027, allowedYears: [2027] },
            issuedAt: '2027-01-20T10:00:00.000Z'
          },
          expected: notePage({
            inset: [
              'PRN number: ER2625001A',
              'Year of issue: 2027',
              'Accepted towards 2027 recycling obligations'
            ],
            status: 'Accepted',
            meaning: acceptedMeaning,
            dateIssued: '20 January 2027',
            decemberWaste: 'No'
          })
        },
        {
          description: 'a december prn issued in december',
          note: {
            ...issuedPrn,
            status: 'awaiting_acceptance',
            issuedAt: '2026-12-10T10:00:00.000Z'
          },
          expected: notePage({
            inset: [...prnInset, blueTag],
            status: 'Awaiting acceptance',
            meaning: awaitingAcceptanceMeaning,
            dateIssued: '10 December 2026'
          })
        },
        {
          description: 'a december prn issued in january',
          note: {
            ...issuedPrn,
            status: 'awaiting_acceptance',
            issuedAt: '2027-01-15T10:00:00.000Z'
          },
          expected: notePage({
            inset: [...prnInset, blueTag],
            status: 'Awaiting acceptance',
            meaning: awaitingAcceptanceMeaning,
            dateIssued: '15 January 2027'
          })
        },
        {
          description:
            'a december prn awaiting acceptance once the issuing window has closed',
          window: ACTIVITY_WINDOW_STATUS.CLOSED,
          note: {
            ...issuedPrn,
            status: 'awaiting_acceptance',
            issuedAt: '2027-01-15T10:00:00.000Z'
          },
          expected: notePage({
            status: 'Awaiting acceptance',
            meaning: awaitingAcceptanceMeaning,
            dateIssued: '15 January 2027'
          })
        },
        {
          description:
            'a december prn issued in january and accepted towards the next year',
          note: {
            ...issuedPrn,
            status: 'accepted',
            obligation: { year: 2027, allowedYears: [2026, 2027] },
            issuedAt: '2027-01-15T10:00:00.000Z'
          },
          expected: notePage({
            inset: [...prnInset, 'Accepted towards 2027 recycling obligations'],
            status: 'Accepted',
            meaning: acceptedMeaning,
            dateIssued: '15 January 2027'
          })
        },
        {
          description:
            'a december prn issued in january and accepted towards its accreditation year',
          note: {
            ...issuedPrn,
            status: 'accepted',
            issuedAt: '2027-01-15T10:00:00.000Z'
          },
          expected: notePage({
            inset: [...prnInset, 'Accepted towards 2026 recycling obligations'],
            status: 'Accepted',
            meaning: acceptedMeaning,
            dateIssued: '15 January 2027'
          })
        },
        {
          description: 'a cancelled december prn',
          note: { ...issuedPrn, status: 'cancelled' },
          expected: notePage({
            status: 'Cancelled',
            meaning: 'The reprocessor, exporter or regulator cancelled the PRN'
          })
        },
        {
          description: 'a december prn awaiting cancellation',
          note: { ...issuedPrn, status: 'awaiting_cancellation' },
          expected: notePage({ status: 'Awaiting cancellation' })
        },
        {
          description: 'a prn whose issuer gave no note and no position',
          note: {
            ...issuedPrn,
            status: 'accepted',
            ...ordinary,
            notes: '',
            issuedBy: { name: 'John Smith', position: '' }
          },
          expected: notePage({
            inset: [...prnInset, 'Accepted towards 2026 recycling obligations'],
            status: 'Accepted',
            meaning: acceptedMeaning,
            position: '',
            decemberWaste: 'No',
            issuerNote: 'Not provided'
          })
        }
      ])(
        'shows the whole note page for $description',
        async (
          {
            url = viewUrl,
            accreditation = fixtureReprocessor,
            window = ACTIVITY_WINDOW_STATUS.OPEN,
            note,
            expected
          },
          { server, msw }
        ) => {
          answersPrnIssuingWindow(msw, { status: window })
          vi.mocked(fetchRequiredAccreditation).mockResolvedValue(accreditation)
          vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
            asPackagingRecyclingNote(note)
          )

          const { result } = await server.inject({
            method: 'GET',
            url,
            auth: mockAuth
          })

          expect(readNotePage(result)).toStrictEqual(expected)
        }
      )

      it('fails the page when the issuing window cannot be read', async ({
        server,
        msw
      }) => {
        answersPrnIssuingWindow(msw, { fails: true })

        const { statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
      })

      it('displays recipient name from PRN data', async ({ server }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            issuedToOrganisation: {
              id: 'producer-1',
              name: 'Custom Recipient Ltd'
            }
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /Custom Recipient Ltd/i)).toBeDefined()
        const html = body.innerHTML
        expect(html).not.toContain('>producer-1<')
      })

      it('displays tradingName when organisation has no registrationType', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            issuedToOrganisation: {
              id: 'producer-1',
              name: 'Legal Name Ltd',
              tradingName: 'Trading Name Ltd'
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /Trading Name Ltd/i)).toBeDefined()
        expect(body.innerHTML).not.toContain('>Legal Name Ltd<')
      })

      it('displays legal name for large producers with registrationType', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            issuedToOrganisation: {
              id: 'producer-1',
              name: 'Legal Name Ltd',
              tradingName: 'Trading Name Ltd',
              registrationType: 'LARGE_PRODUCER'
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /Legal Name Ltd/i)).toBeDefined()
        expect(body.innerHTML).not.toContain('>Trading Name Ltd<')
      })

      it('displays tradingName for compliance schemes with registrationType', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            issuedToOrganisation: {
              id: 'scheme-1',
              name: 'Scheme Legal Ltd',
              tradingName: 'Scheme Trading Name',
              registrationType: 'COMPLIANCE_SCHEME'
            }
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /Scheme Trading Name/i)).toBeDefined()
        expect(body.innerHTML).not.toContain('>Scheme Legal Ltd<')
      })

      it('displays awaiting authorisation status with blue tag', async ({
        server
      }) => {
        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const tag = main.querySelector('.govuk-tag--blue')
        expect(tag).toBeDefined()
        expect(tag.textContent.trim()).toBe('Awaiting authorisation')
      })

      it('displays awaiting acceptance status with purple tag', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'awaiting_acceptance'
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const tag = main.querySelector('.govuk-tag--purple')
        expect(tag).toBeDefined()
        expect(tag.textContent.trim()).toBe('Awaiting acceptance')
      })

      it('displays back link to list page', async ({ server }) => {
        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document

        const backLink = body.querySelector('.govuk-back-link')
        expect(backLink).toBeDefined()
        expect(backLink.getAttribute('href')).toBe(listUrl)
      })

      it('displays return link to PRN list', async ({ server }) => {
        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const returnLink = getByText(main, /Return to PRN list/i)
        expect(returnLink).toBeDefined()
        expect(returnLink.getAttribute('href')).toBe(listUrl)
      })

      describe('for a regulator, who walks the trail back', () => {
        const asRegulator = (server) =>
          server.inject({
            method: 'GET',
            url: viewUrl,
            auth: buildMockAuth({
              provider: OIDC_ENTRA_ID,
              ...sessionIdentity(IDENTITIES.regulator)
            })
          })

        beforeEach(() => {
          config.set('featureFlags.regulatorAccess', true)
        })

        afterEach(() => {
          config.set('featureFlags.regulatorAccess', false)
        })

        it('walks from all organisations down to the note', async ({
          server
        }) => {
          const { result } = await asRegulator(server)
          const { body } = new JSDOM(result).window.document

          expect(
            Array.from(body.querySelectorAll('.govuk-breadcrumbs__link')).map(
              (link) => link.getAttribute('href')
            )
          ).toStrictEqual([
            '/regulators/home',
            `/organisations/${organisationNumber}`,
            `/organisations/${organisationNumber}/registrations/${registrationNumber}`,
            `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}`,
            listUrl
          ])
        })

        it('names each step of the trail, ending on the note', async ({
          server
        }) => {
          const { result } = await asRegulator(server)
          const { body } = new JSDOM(result).window.document

          expect(
            Array.from(
              body.querySelectorAll('.govuk-breadcrumbs__list-item'),
              (item) => item.textContent?.trim()
            )
          ).toStrictEqual([
            'All organisations',
            'Reprocessor Organisation',
            'Registration details',
            'Accreditation details',
            'PRNs (2026)',
            'prn-789'
          ])
        })

        it('offers neither the back link nor the return link', async ({
          server
        }) => {
          const { result } = await asRegulator(server)
          const { body } = new JSDOM(result).window.document

          expect(body.querySelector('.govuk-back-link')).toBeNull()
          expect(queryByText(getByRole(body, 'main'), /Return to/i)).toBeNull()
        })
      })

      it('displays accepted status with green tag', async ({ server }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'accepted'
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const tag = main.querySelector('.govuk-tag--green')
        expect(tag).toBeDefined()
        expect(tag.textContent.trim()).toBe('Accepted')
      })

      it('displays cancelled status with red tag', async ({ server }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'cancelled'
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const tag = main.querySelector('.govuk-tag--red')
        expect(tag).toBeDefined()
        expect(tag.textContent.trim()).toBe('Cancelled')
      })

      it('shows regulator logos above the heading in agency order', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'awaiting_acceptance'
          })
        )

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        const { window } = new JSDOM(result)
        const main = getByRole(window.document.body, 'main')
        const logos = getAllByRole(main, 'img')
        const heading = getByRole(main, 'heading', { level: 1 })

        expect({
          order: logos.map((logo) => logo.getAttribute('alt')),
          aboveHeading: logos.every(
            (logo) =>
              logo.compareDocumentPosition(heading) &
              window.Node.DOCUMENT_POSITION_FOLLOWING
          )
        }).toStrictEqual({
          order: [
            'Environment Agency',
            'Northern Ireland Environment Agency (NIEA)',
            'Scottish Environment Protection Agency (SEPA)',
            'Natural Resources Wales'
          ],
          aboveHeading: true
        })
      })

      it('returns 404 when registration not found', async ({ server }) => {
        vi.mocked(fetchRequiredAccreditation).mockRejectedValue(
          Boom.notFound('Registration not found')
        )

        const { statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.notFound)
      })

      it('returns 404 when PRN not found', async ({ server }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockRejectedValue(
          Boom.notFound('PRN not found')
        )

        const { statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.notFound)
      })

      it('handles unknown status gracefully', async ({ server }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'some_unknown_status'
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        // Unknown status should be displayed as-is
        expect(getByText(main, /some_unknown_status/i)).toBeDefined()
      })

      it('handles null material gracefully', async ({ server }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            material: null
          })
        )

        const { statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)
      })

      it('does not display Issue button on certificate page (actions are on action page)', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'awaiting_authorisation'
          })
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(queryByRole(main, 'button', { name: /Issue/i })).toBeNull()
      })

      it('does not display error summary on certificate page (errors shown on action page)', async ({
        server
      }) => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: `${viewUrl}?error=insufficient_balance`,
          auth: mockAuth
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const errorSummary = main.querySelector('.govuk-error-summary')
        expect(errorSummary).toBeNull()
      })
    })

    describe('POST /issue (issue PRN)', () => {
      it('updates PRN status to awaiting_acceptance and redirects to issued page', async ({
        server
      }) => {
        vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
          asPackagingRecyclingNote({
            ...mockPrnFromBackend,
            status: 'awaiting_authorisation'
          })
        )
        vi.mocked(updatePrnStatus).mockResolvedValue(
          asUpdatePrnStatusResponse({
            ...mockPrnFromBackend,
            status: 'awaiting_acceptance',
            prnNumber: 'ER2625001A'
          })
        )

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          viewUrl,
          { auth: mockAuth }
        )

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: issueUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { crumb }
        })

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(
          `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${prnId}/issued`
        )
        expect(updatePrnStatus).toHaveBeenCalledWith(
          keys,
          prnId,
          { status: 'awaiting_acceptance' },
          mockCredentials.backendToken
        )
      })
    })

    describe('draft PRN view (creation flow)', () => {
      it('displays check page with create button when draft in session', async ({
        server
      }) => {
        // Mock with isDecemberWaste: true to cover that branch
        vi.mocked(createPrn).mockResolvedValue(
          asCreatePrnResponse({
            ...mockPrnCreated,
            isDecemberWaste: true
          })
        )

        // First create a draft by POSTing to create
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        // Now GET /view should show check page with draft
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        // Should show create button (draft flow)
        const createButton = main.querySelector('button.govuk-button')
        expect(createButton.textContent).toContain('Create PRN')
        expect(createButton.getAttribute('data-prevent-double-click')).toBe(
          'true'
        )
        // Should show check page heading
        expect(getByText(main, /Check before creating PRN/i)).toBeDefined()
        // Should show December waste as Yes
        expect(getByText(main, /^Yes$/)).toBeDefined()
      })

      it('hides the discard link from a regulator', async ({ server }) => {
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: buildMockAuth({
            provider: OIDC_ENTRA_ID,
            ...sessionIdentity(IDENTITIES.regulator)
          }),
          headers: { cookie: cookies }
        })

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(queryByText(main, /Discard and start again/i)).toBeNull()
      })

      it('offers only discarding the draft once the issuing window has closed', async ({
        server,
        msw
      }) => {
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )
        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })
        const cookies = mergeCookies(
          csrfCookie,
          ...extractCookieValues(postResponse.headers['set-cookie'])
        )
        answersPrnIssuingWindow(msw, { status: ACTIVITY_WINDOW_STATUS.CLOSED })

        const { result } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        const main = getByRole(new JSDOM(result).window.document.body, 'main')

        expect(queryByRole(main, 'button', { name: 'Create PRN' })).toBeNull()
        expect(
          getByRole(main, 'link', { name: /Discard and start again/i })
        ).toBeDefined()
      })

      it('displays discard link below create button on check page', async ({
        server
      }) => {
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        // Should show discard link pointing to discard confirmation page
        const discardLink = getByText(main, /Discard and start again/i)
        expect(discardLink.tagName).toBe('A')
        expect(discardLink.classList.contains('govuk-link')).toBe(true)
        const expectedDiscardUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${prnId}/discard`
        expect(discardLink.getAttribute('href')).toBe(expectedDiscardUrl)
        expect(main.querySelector('.govuk-button--warning')).toBeNull()
      })

      it('displays "Not provided" when notes are empty in draft', async ({
        server
      }) => {
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        // Create draft without notes
        const payloadWithoutNotes = { ...validPayload, notes: '' }

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...payloadWithoutNotes, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /Not provided/i)).toBeDefined()
      })

      it('displays the issuer display name on check page', async ({
        server
      }) => {
        vi.mocked(fetchRequiredAccreditation).mockResolvedValue(
          buildRegistrationWithAccreditation({
            ...fixtureReprocessor,
            organisation: {
              name: 'Legal Reprocessor Ltd',
              displayName: 'Reprocessor Trading'
            }
          })
        )

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const rows = body.querySelectorAll('.govuk-summary-list__row')
        const issuerRow = Array.from(rows).find((row) =>
          row
            .querySelector('.govuk-summary-list__key')
            ?.textContent?.includes('Issuer')
        )

        expect(issuerRow).toBeDefined()
        expect(
          issuerRow
            .querySelector('.govuk-summary-list__value')
            ?.textContent?.trim()
        ).toBe('Reprocessor Trading')
        expect(body.innerHTML).not.toContain('>Legal Reprocessor Ltd<')
      })

      it('displays PRN details rows in correct order per design', async ({
        server
      }) => {
        vi.mocked(createPrn).mockResolvedValue(mockPrnCreated)

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const summaryLists = body.querySelectorAll('.govuk-summary-list')
        // First summary list is PRN details
        const prnDetailsList = summaryLists[0]
        const keys = [
          ...prnDetailsList.querySelectorAll('.govuk-summary-list__key')
        ].map((el) => el.textContent.trim())

        expect(keys).toStrictEqual([
          'Packaging producer or compliance scheme',
          'Tonnage',
          'Tonnage in words',
          'Process to be used',
          'December waste?',
          'Issuer',
          'Issued date',
          'Issued by',
          'Position',
          'Issuer notes'
        ])
      })

      it('displays tonnage in words generated from tonnage value', async ({
        server
      }) => {
        vi.mocked(createPrn).mockResolvedValue(mockPrnCreated)

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        expect(getByText(main, /One hundred/)).toBeDefined()
      })

      it('displays PERN check page for exporter registration', async ({
        server
      }) => {
        vi.mocked(fetchRequiredAccreditation).mockResolvedValue(fixtureExporter)
        vi.mocked(createPrn).mockResolvedValue(mockPernCreated)

        const exporterPayload = {
          ...validPayload,
          wasteProcessingType: 'exporter'
        }

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const postResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...exporterPayload, crumb }
        })

        const postCookieValues = extractCookieValues(
          postResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...postCookieValues)

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: pernViewUrl,
          auth: mockAuth,
          headers: { cookie: cookies }
        })

        expect(statusCode).toBe(statusCodes.ok)

        const dom = new JSDOM(result)
        const { body } = dom.window.document
        const main = getByRole(body, 'main')

        const createButton = main.querySelector('button.govuk-button')
        expect(createButton).toBeDefined()
        expect(createButton.textContent).toContain('Create PERN')
        expect(createButton.getAttribute('data-prevent-double-click')).toBe(
          'true'
        )
        expect(getByText(main, /Check before creating PERN/i)).toBeDefined()
      })
    })

    describe('POST /view (confirm creation)', () => {
      it('redirects to created page after confirming', async ({ server }) => {
        // Create draft first
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const createResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const createCookieValues = extractCookieValues(
          createResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...createCookieValues)

        // POST to confirm
        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies },
          payload: { crumb }
        })

        const createdUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${prnId}/created`

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(createdUrl)
        expect(updatePrnStatus).toHaveBeenCalledWith(
          keys,
          prnId,
          { status: 'awaiting_authorisation' },
          mockCredentials.backendToken
        )
      })

      it('redirects to create when no draft in session', async ({ server }) => {
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const { statusCode, headers } = await server.inject({
          method: 'POST',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { crumb }
        })

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(createUrl)
      })

      it('returns 500 when updatePrnStatus fails', async ({ server }) => {
        vi.mocked(updatePrnStatus).mockRejectedValueOnce(
          new Error('Backend error')
        )

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const createResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const createCookieValues = extractCookieValues(
          createResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...createCookieValues)

        const { statusCode } = await server.inject({
          method: 'POST',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies },
          payload: { crumb }
        })

        expect(statusCode).toBe(statusCodes.internalServerError)
        expect(server.loggerMocks.error).toHaveBeenCalledWith({
          message: 'Failed to confirm PRN',
          error: {
            code: 'prn_confirm_failed',
            id: expect.any(String),
            message: 'Failed to confirm PRN',
            stack_trace: expect.any(String),
            type: 'Internal Server Error'
          },
          event: {
            category: 'http',
            action: 'confirm_prn',
            kind: 'event',
            outcome: 'failure',
            reason: 'type=Error code=unknown'
          },
          http: { response: { status_code: 500 } }
        })
      })

      it('re-throws Boom errors from updatePrnStatus', async ({ server }) => {
        vi.mocked(updatePrnStatus).mockRejectedValueOnce(
          Boom.forbidden('Not authorised')
        )

        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const createResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        const createCookieValues = extractCookieValues(
          createResponse.headers['set-cookie']
        )
        const cookies = mergeCookies(csrfCookie, ...createCookieValues)

        const { statusCode } = await server.inject({
          method: 'POST',
          url: viewUrl,
          auth: mockAuth,
          headers: { cookie: cookies },
          payload: { crumb }
        })

        expect(statusCode).toBe(statusCodes.forbidden)
      })

      /**
       * Creates the draft, then confirms it, returning the confirm response.
       * @param {HapiServer} server
       */
      const createThenConfirm = async (server) => {
        const { cookie: csrfCookie, crumb } = await getCsrfToken(
          server,
          createUrl,
          { auth: mockAuth }
        )

        const createResponse = await server.inject({
          method: 'POST',
          url: createUrl,
          auth: mockAuth,
          headers: { cookie: csrfCookie },
          payload: { ...validPayload, crumb }
        })

        return server.inject({
          method: 'POST',
          url: viewUrl,
          auth: mockAuth,
          headers: {
            cookie: mergeCookies(
              csrfCookie,
              ...extractCookieValues(createResponse.headers['set-cookie'])
            )
          },
          payload: { crumb }
        })
      }

      /**
       * The backend's refusal of a raise its balances cannot cover.
       * @param {string} exceededBalance
       */
      const insufficientBalanceRefusal = (exceededBalance) => {
        const refusal = Boom.conflict('Insufficient available waste balance')
        refusal.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'
        refusal.output.payload.exceededBalance = exceededBalance
        return refusal
      }

      it('discards the draft and redirects naming the combined balance when the backend refuses the confirm', async ({
        server
      }) => {
        vi.mocked(createPrn).mockResolvedValue(
          asCreatePrnResponse({ ...mockPrnCreated, isDecemberWaste: true })
        )
        vi.mocked(updatePrnStatus).mockRejectedValueOnce(
          insufficientBalanceRefusal('combined')
        )

        const { statusCode, headers } = await createThenConfirm(server)

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(
          `${createUrl}?error=insufficient_balance&pool=december&exceededBalance=combined`
        )
        expect(updatePrnStatus).toHaveBeenLastCalledWith(
          keys,
          prnId,
          { status: 'discarded' },
          mockCredentials.backendToken
        )
        expect(server.loggerMocks.warn).toHaveBeenCalledWith({
          message: 'PRN tonnage exceeds available waste balance',
          event: {
            action: 'prn_tonnage_exceeds_balance',
            reference: prnId,
            reason: 'tonnage=100 exceededBalance=combined'
          }
        })
      })

      it('discards the draft and redirects naming the pool when the backend refuses the confirm', async ({
        server
      }) => {
        vi.mocked(updatePrnStatus).mockRejectedValueOnce(
          insufficientBalanceRefusal('pool')
        )

        const { statusCode, headers } = await createThenConfirm(server)

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(
          `${createUrl}?error=insufficient_balance&exceededBalance=pool`
        )
      })

      it('confirms without reading the waste balance', async ({ server }) => {
        const { headers } = await createThenConfirm(server)

        expect(headers.location).toBe(
          `/organisations/${organisationNumber}/registrations/${registrationNumber}/accreditations/${year}/packaging-recycling-notes/${prnId}/created`
        )
        expect(fetchOrganisationWasteBalances).not.toHaveBeenCalled()
      })

      it('throws a 500 when discarding the refused draft fails', async ({
        server
      }) => {
        vi.mocked(updatePrnStatus)
          .mockRejectedValueOnce(insufficientBalanceRefusal('pool'))
          .mockRejectedValueOnce(new Error('Backend error'))

        const { statusCode } = await createThenConfirm(server)

        expect(statusCode).toBe(statusCodes.internalServerError)
      })
    })
  })

  describe('journey events', () => {
    it('should record the create journey end once the note is confirmed', async ({
      server
    }) => {
      const { cookie: csrfCookie, crumb } = await getCsrfToken(
        server,
        createUrl,
        { auth: mockAuth }
      )

      const createResponse = await server.inject({
        method: 'POST',
        url: createUrl,
        auth: mockAuth,
        headers: { cookie: csrfCookie },
        payload: { ...validPayload, crumb }
      })

      const cookies = mergeCookies(
        csrfCookie,
        ...extractCookieValues(createResponse.headers['set-cookie'])
      )

      await server.inject({
        method: 'POST',
        url: viewUrl,
        auth: mockAuth,
        headers: { cookie: cookies },
        payload: { crumb }
      })

      expect(metrics.journey.end).toHaveBeenCalledWith(
        expect.anything(),
        JOURNEY.createPrn,
        listUrl
      )
    })
  })
})
