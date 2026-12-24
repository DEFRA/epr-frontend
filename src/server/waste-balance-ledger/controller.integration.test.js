import { config } from '#config/config.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { SCOPES } from '#server/auth/scopes.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import { asHtml } from '#server/common/test-helpers/dom.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import {
  buildAccreditationView,
  buildOrganisationView,
  buildRegistrationView
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import { beforeEach, it } from '#vite/fixtures/server.js'
import { getByRole, queryByText } from '@testing-library/dom'
import { http, HttpResponse } from 'msw'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'

const backendUrl = config.get('eprBackendUrl')

const registeredOnlyRegistration = buildRegistrationView({
  accreditations: {}
})

const organisation = buildOrganisationView({
  organisationNumber: toOrganisationNumber('50002'),
  name: 'ACME ltd',
  displayName: 'ACME ltd',
  registrations: {
    REG001234: buildRegistrationView({
      wasteProcessingType: 'reprocessor',
      reprocessingType: 'input',
      site: { address: { fullAddress: '1 Glass Street, Leeds' } },
      accreditations: {
        2026: buildAccreditationView({
          accreditationNumber: toAccreditationNumber('ACC001234')
        })
      }
    }),
    REG004567: buildRegistrationView({
      wasteProcessingType: 'exporter',
      accreditations: {
        2026: buildAccreditationView({
          accreditationNumber: toAccreditationNumber('ACC004567')
        })
      }
    }),
    REG006789: registeredOnlyRegistration
  }
})

const readsOrganisation = vi.fn()

const organisationPath = '/organisations/50002'
const accreditedRegistrationPath = `${organisationPath}/registrations/REG001234`
const accreditationPath = `${accreditedRegistrationPath}/accreditations/2026`
const registeredOnlyRegistrationPath = `${organisationPath}/registrations/REG006789`

const accreditedPath = `${accreditationPath}/waste-balance-ledger`

const accreditedLedgerUrl = `${backendUrl}${accreditationPath}/ledger`

const regulator = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  profile: { id: 'entra-user-1', email: 'regulator@example.com' },
  backendToken: toBackendToken('regulator-backend-token'),
  ...sessionIdentity(IDENTITIES.regulator)
})

const operator = buildMockAuth()

const regulatorWithoutLedgerScope = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  profile: { id: 'entra-user-2', email: 'no.ledger@example.com' },
  role: IDENTITIES.regulator.role,
  scope: [SCOPES.organisationSearch]
})

const prnCreated = {
  number: 2,
  kind: 'prn-created',
  createdAt: '2026-02-01T10:30:00.000Z',
  prn: { id: 'prn-1', prnNumber: null, tonnage: 12.5 },
  balance: {
    opening: { total: 100, available: 100 },
    closing: { total: 100, available: 87.5 }
  },
  createdBy: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' }
}

const prnIssued = {
  number: 3,
  kind: 'prn-issued',
  createdAt: '2026-02-15T15:09:00.000Z',
  prn: { id: 'prn-1', prnNumber: '240000123', tonnage: 12.5 },
  balance: {
    opening: { total: 100, available: 87.5 },
    closing: { total: 87.5, available: 87.5 }
  },
  createdBy: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' }
}

const summaryLogSubmitted = {
  number: 1,
  kind: 'summary-log-submitted',
  createdAt: '2026-01-04T09:00:00.000Z',
  summaryLog: { id: 'log-1', creditTotal: 100 },
  balance: {
    opening: { total: 0, available: 0 },
    closing: { total: 100, available: 100 }
  },
  createdBy: { id: 'system', name: 'backfill' }
}

/**
 * @param {unknown[]} events
 * @returns {{ events: unknown[] }}
 */
const ledgerOf = (events) => ({ events })

/**
 * @param {string} html
 */
const documentOf = (html) => new JSDOM(html).window.document.body

/**
 * @param {ReturnType<typeof documentOf>} body
 * @returns {string[][]}
 */
const rowsOf = (body) =>
  Array.from(body.querySelectorAll('tbody tr')).map((row) =>
    Array.from(row.querySelectorAll('th, td')).map((cell) =>
      cell.textContent.trim()
    )
  )

/**
 * @param {ReturnType<typeof documentOf>} body
 */
const crumbsOf = (body) =>
  Array.from(body.querySelectorAll('.govuk-breadcrumbs__list-item'))

/**
 * @param {ReturnType<typeof crumbsOf>} crumbs
 * @returns {(string | undefined)[]}
 */
const textOf = (crumbs) => crumbs.map((crumb) => crumb.textContent?.trim())

describe('the waste balance ledger page', () => {
  beforeAll(() => {
    config.set('featureFlags.regulatorAccess', true)
    config.set('featureFlags.wasteRecordsDownload', true)
  })

  beforeEach(({ msw }) => {
    msw.use(
      http.get(`${backendUrl}${organisationPath}`, () => {
        readsOrganisation()
        return HttpResponse.json(organisation)
      })
    )
  })

  afterAll(() => {
    config.set('featureFlags.regulatorAccess', false)
    config.set('featureFlags.wasteRecordsDownload', false)
  })

  describe('a regulator', () => {
    it('reads the ledger of the accreditation the address names, each event stating what it moved', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () =>
          HttpResponse.json(
            ledgerOf([summaryLogSubmitted, prnCreated, prnIssued])
          )
        )
      )

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(rowsOf(documentOf(asHtml(result)))).toStrictEqual([
        [
          '15 February 2026, 3:09pm',
          'PRN issued\n240000123',
          'N/A',
          '87.50',
          'Ada Lovelace (ada@example.com)',
          'View 240000123'
        ],
        [
          '1 February 2026, 10:30am',
          'PRN created',
          '-12.50',
          '87.50',
          'Ada Lovelace (ada@example.com)',
          'View 1 February 2026, 10:30am'
        ],
        [
          '4 January 2026, 9:00am',
          'Summary log submitted',
          '+100.00',
          '100.00',
          'System',
          'Download XLSX 4 January 2026, 9:00am\nDownload CSV 4 January 2026, 9:00am'
        ]
      ])
    })

    it.for([
      { kind: 'prn-accepted', name: 'PRN accepted' },
      { kind: 'prn-cancelled-after-issue', name: 'PRN cancelled after issue' },
      { kind: 'prn-created', name: 'PRN created' },
      { kind: 'prn-creation-cancelled', name: 'PRN cancelled before issue' },
      { kind: 'prn-issued', name: 'PRN issued' },
      { kind: 'prn-rejected', name: 'PRN rejected' },
      { kind: 'summary-log-submitted', name: 'Summary log submitted' }
    ])(
      'names a $kind event "$name"',
      async ({ kind, name }, { msw, server }) => {
        const event =
          kind === 'summary-log-submitted'
            ? summaryLogSubmitted
            : { ...prnIssued, kind }
        msw.use(
          http.get(accreditedLedgerUrl, () =>
            HttpResponse.json(ledgerOf([event]))
          )
        )

        const { result } = await server.inject({
          method: 'GET',
          url: accreditedPath,
          auth: regulator
        })
        const [row] = rowsOf(documentOf(asHtml(result)))

        expect(row[1].split('\n')[0]).toBe(name)
      }
    )

    it('states what a transfer moved beneath its name, and that the available balance did not move', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () =>
          HttpResponse.json(
            ledgerOf([
              {
                number: 4,
                kind: 'waste-balance-transferred',
                createdAt: '2026-12-24T13:00:00.000Z',
                transfer: {
                  kind: 'decemberPartTonne',
                  tonnage: 0.25,
                  from: 'december',
                  to: 'nonDecember'
                },
                balance: {
                  opening: { total: 20.21, available: 20.21 },
                  closing: { total: 20.21, available: 20.21 }
                },
                createdBy: {
                  id: 'user-1',
                  name: 'Ada Lovelace',
                  email: 'ada@example.com'
                }
              }
            ])
          )
        )
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      expect(rowsOf(documentOf(asHtml(result)))).toStrictEqual([
        [
          '24 December 2026, 1:00pm',
          'December part-tonne transferred\n0.25 tonnes from December to non-December',
          'N/A',
          '20.21',
          'Ada Lovelace (ada@example.com)',
          ''
        ]
      ])
    })

    it('offers the workbook alone while the records are dark', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () =>
          HttpResponse.json(ledgerOf([summaryLogSubmitted]))
        )
      )
      config.set('featureFlags.wasteRecordsDownload', false)

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      config.set('featureFlags.wasteRecordsDownload', true)

      expect(
        rowsOf(documentOf(asHtml(result)))
          .at(0)
          ?.at(5)
      ).toBe('Download XLSX 4 January 2026, 9:00am')
    })

    it('returns a note opened from a row to this page', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () =>
          HttpResponse.json(ledgerOf([prnIssued]))
        )
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      // This ledger is a page of its own, not the section on the
      // accreditation, so the note comes back here.
      expect(asHtml(result)).toContain(
        `${accreditationPath}/packaging-recycling-notes/${prnIssued.prn.id}/view`
      )
    })

    it('heads the six columns, and offers neither a sequence number nor a payload', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () =>
          HttpResponse.json(ledgerOf([prnIssued]))
        )
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      const body = documentOf(asHtml(result))
      const headings = Array.from(body.querySelectorAll('thead th')).map(
        (cell) => cell.textContent.trim()
      )

      expect(headings).toStrictEqual([
        'Date',
        'Event',
        'Tonnage',
        'Waste balance available (tonnes)',
        'Who',
        'Actions'
      ])
      expect(queryByText(body, 'Number')).toBeNull()
      expect(queryByText(body, 'Payload')).toBeNull()
    })

    it('names the records the ledger sits under, down to the accreditation', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () => HttpResponse.json(ledgerOf([])))
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      const heading = getByRole(documentOf(asHtml(result)), 'heading', {
        level: 1
      })

      expect(heading.textContent).toContain('ACME ltd - REG001234 - ACC001234')
      expect(heading.textContent).toContain('Waste balance ledger')
    })

    it('titles the page by the accreditation number', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () => HttpResponse.json(ledgerOf([])))
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      expect(documentOf(asHtml(result)).ownerDocument.title).toContain(
        'ACC001234: Waste balance ledger'
      )
    })

    it('walks back through the accreditation by the breadcrumbs, with no back link', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () => HttpResponse.json(ledgerOf([])))
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      const body = documentOf(asHtml(result))
      const crumbs = crumbsOf(body)

      expect(body.querySelector('.govuk-back-link')).toBeNull()
      expect(textOf(crumbs)).toStrictEqual([
        'All organisations',
        'ACME ltd',
        'Registration details',
        'Accreditation details',
        'Waste balance ledger'
      ])
      expect(
        crumbs.map((crumb) => crumb.querySelector('a')?.getAttribute('href'))
      ).toStrictEqual([
        '/regulators/home',
        organisationPath,
        accreditedRegistrationPath,
        accreditationPath,
        undefined
      ])
    })

    it('carries the phase banner the layout offers every page', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () => HttpResponse.json(ledgerOf([])))
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      expect(
        documentOf(asHtml(result)).querySelector('.govuk-phase-banner')
      ).not.toBeNull()
    })

    it("names an exporter's notes PERNs, as its registration requires", async ({
      msw,
      server
    }) => {
      const exporterAccreditationPath = `${organisationPath}/registrations/REG004567/accreditations/2026`
      msw.use(
        http.get(`${backendUrl}${exporterAccreditationPath}/ledger`, () =>
          HttpResponse.json(ledgerOf([prnIssued]))
        )
      )

      const { result } = await server.inject({
        method: 'GET',
        url: `${exporterAccreditationPath}/waste-balance-ledger`,
        auth: regulator
      })

      const body = documentOf(asHtml(result))

      expect(rowsOf(body).at(0)?.at(1)).toBe('PERN issued\n240000123')
    })

    it('says so where nothing has moved the balance yet', async ({
      msw,
      server
    }) => {
      msw.use(
        http.get(accreditedLedgerUrl, () => HttpResponse.json(ledgerOf([])))
      )

      const { result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      const body = documentOf(asHtml(result))

      expect(body.querySelector('table')).toBeNull()
      expect(
        queryByText(body, 'Nothing has changed this waste balance yet.')
      ).not.toBeNull()
    })

    it('refuses a year the service does not answer for without asking the backend', async ({
      msw,
      server
    }) => {
      /** @type {string[]} */
      const backendRequests = []
      msw.events.on('request:start', ({ request }) => {
        if (request.url.startsWith(backendUrl)) {
          backendRequests.push(request.url)
        }
      })

      const { statusCode } = await server.inject({
        method: 'GET',
        url: `${accreditedRegistrationPath}/accreditations/2023/waste-balance-ledger`,
        auth: regulator
      })

      expect(statusCode).toBe(statusCodes.notFound)
      expect(backendRequests).toStrictEqual([])
    })

    it('refuses a year the registration holds no accreditation for, rather than reporting an empty ledger', async ({
      server
    }) => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: `${accreditedRegistrationPath}/accreditations/2025/waste-balance-ledger`,
        auth: regulator
      })

      expect(statusCode).toBe(statusCodes.notFound)
    })

    it('serves the ledger of a cancelled accreditation, which keeps its ledger', async ({
      msw,
      server
    }) => {
      const cancelled = buildOrganisationView({
        organisationNumber: toOrganisationNumber('50002'),
        registrations: {
          REG001234: buildRegistrationView({
            accreditations: {
              2026: buildAccreditationView({
                status: { current: 'cancelled', timeline: [] }
              })
            }
          })
        }
      })
      msw.use(
        http.get(`${backendUrl}${organisationPath}`, () =>
          HttpResponse.json(cancelled)
        ),
        http.get(accreditedLedgerUrl, () =>
          HttpResponse.json(ledgerOf([summaryLogSubmitted]))
        )
      )

      const { statusCode } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulator
      })

      expect(statusCode).toBe(statusCodes.ok)
    })

    it('refuses the accredited address for a registration with no accreditation', async ({
      server
    }) => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: `${registeredOnlyRegistrationPath}/accreditations/2026/waste-balance-ledger`,
        auth: regulator
      })

      expect(statusCode).toBe(statusCodes.notFound)
    })
  })

  describe('an operator', () => {
    it('is refused the page, and asks the backend for nothing', async ({
      server
    }) => {
      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: operator
      })

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(
        getByRole(documentOf(asHtml(result)), 'heading', {
          level: 1
        }).textContent.trim()
      ).toBe('You do not have permission')
      expect(readsOrganisation).not.toHaveBeenCalled()
    })
  })

  describe('a session the backend granted no ledger scope', () => {
    it('is refused the page, whatever role it carries', async ({ server }) => {
      const { statusCode } = await server.inject({
        method: 'GET',
        url: accreditedPath,
        auth: regulatorWithoutLedgerScope
      })

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(readsOrganisation).not.toHaveBeenCalled()
    })
  })
})
