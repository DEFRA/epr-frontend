import { buildPackagingRecyclingNote } from '#server/common/test-helpers/prn-fixtures.js'
/** @import { HapiServer } from '#server/common/hapi-types.js'; */
import { toYear } from '#server/common/helpers/year.js'
import { config } from '#config/config.js'
import { OIDC_ENTRA_ID } from '#server/auth/plugins/entra-id.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import {
  buildMockAuth,
  sessionIdentity
} from '#server/common/test-helpers/auth-helper.js'
import { asHtml } from '#server/common/test-helpers/dom.js'
import { IDENTITIES } from '#server/common/test-helpers/identity-helper.js'
import {
  buildAccreditationView,
  buildRegistrationView,
  buildRegistrationWithAccreditation
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import { beforeEach, it } from '#vite/fixtures/server.js'
import { answersPrnWindowsOpen } from '#server/common/test-helpers/prn-issuing-window.js'
import { getAllByRole, getByRole } from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { http, HttpResponse } from 'msw'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'

import organisationData from '#fixtures/organisation/organisationData.json' with { type: 'json' }

import { fetchPrnListDetails } from './helpers/fetch-prn-list-details.js'

/**
 * @import { TonnageBand } from '#domain/organisations/model.js'
 * @import { PrnListDetails } from './helpers/fetch-prn-list-details.js'
 */

vi.mock(import('./helpers/fetch-prn-list-details.js'))

const organisationId = organisationData.id
const keys = {
  organisationNumber: toOrganisationNumber('50002'),
  registrationNumber: toRegistrationNumber('REG001234'),
  year: toYear(2026)
}
const organisationPath = '/organisations/50002'
const registrationPath = `${organisationPath}/registrations/REG001234`
const accreditationPath = `${registrationPath}/accreditations/2026`
const path = `${accreditationPath}/packaging-recycling-notes`

const operator = buildMockAuth({ linkedOrganisationId: organisationId })

const regulator = buildMockAuth({
  provider: OIDC_ENTRA_ID,
  profile: { id: 'entra-user-1', email: 'ines.harlow@example.gov.uk' },
  ...sessionIdentity(IDENTITIES.regulator)
})

/**
 * @param {Partial<PrnListDetails['packagingRecyclingNotes'][number]> & { status: string }} note
 * @returns {PrnListDetails['packagingRecyclingNotes'][number]}
 */
const aNote = (note) =>
  buildPackagingRecyclingNote({ id: `note-${note.status}`, ...note })

const packagingRecyclingNotes = [
  aNote({ status: 'awaiting_authorisation' }),
  aNote({ status: 'awaiting_cancellation' }),
  aNote({
    status: 'accepted',
    prnNumber: '240000123',
    issuedAt: '2026-01-28T09:00:00.000Z',
    isDecemberWaste: true
  }),
  aNote({
    status: 'cancelled',
    prnNumber: '240000124',
    issuedAt: '2026-01-29T09:00:00.000Z'
  }),
  aNote({ status: 'draft' }),
  aNote({ status: 'discarded' })
]

const reprocessor = buildRegistrationView({
  wasteProcessingType: 'reprocessor',
  reprocessingType: 'input',
  site: { address: { fullAddress: 'Kirkby Industrial Estate' } }
})

/** @type {PrnListDetails} */
const details = {
  ...buildRegistrationWithAccreditation({
    organisation: {
      organisationNumber: toOrganisationNumber('50002'),
      name: 'Kirkby Plastics Ltd',
      displayName: 'Kirkby Plastics Ltd'
    },
    registration: reprocessor,
    accreditation: buildAccreditationView({
      accreditationNumber: toAccreditationNumber('A26ER5001180114PL')
    }),
    registrationNumber: keys.registrationNumber
  }),
  packagingRecyclingNotes,
  issuingWindowClosed: false
}

/**
 * @param {HapiServer} server
 * @param {ReturnType<typeof buildMockAuth>} auth
 */
const visit = async (server, auth) => {
  const response = await server.inject({ method: 'GET', url: path, auth })

  return { statusCode: response.statusCode, body: asHtml(response.result) }
}

/** @param {string} body */
const documentOf = (body) => new JSDOM(body).window.document.body

/** @param {ReturnType<typeof getAllByRole>} cells */
const textOf = (cells) => cells.map((cell) => cell.textContent?.trim())

/**
 * @param {string} body
 * @param {string} panelId
 */
const panel = (body, panelId) =>
  /** @type {Parameters<typeof getAllByRole>[0]} */ (
    documentOf(body).querySelector(`#${panelId}`)
  )

describe('the regulator PRNs detailed view', () => {
  beforeAll(() => {
    config.set('featureFlags.regulatorAccess', true)
  })

  beforeEach(({ msw }) => {
    answersPrnWindowsOpen(msw)
    vi.mocked(fetchPrnListDetails).mockResolvedValue(details)
  })

  afterAll(() => {
    config.set('featureFlags.regulatorAccess', false)
  })

  it('draws the same tabs and tables the operator is shown', async ({
    server
  }) => {
    const { statusCode, body } = await visit(server, regulator)

    expect(statusCode).toBe(statusCodes.ok)

    // Two tables in the awaiting-action tab, one in each of the others.
    expect(getAllByRole(panel(body, 'awaiting-action'), 'table')).toHaveLength(
      2
    )
    expect(getAllByRole(panel(body, 'issued'), 'table')).toHaveLength(1)
    expect(getAllByRole(panel(body, 'cancelled'), 'table')).toHaveLength(1)
  })

  it('heads the issued table as the operator does', async ({ server }) => {
    const { body } = await visit(server, regulator)
    const table = getByRole(panel(body, 'issued'), 'table')

    expect(textOf(getAllByRole(table, 'columnheader'))).toStrictEqual([
      'PRN number',
      'Producer or compliance scheme',
      'Date issued',
      'Tonnage',
      'December waste?',
      'Status',
      'View in new tab'
    ])
  })

  it('shows December waste as Yes or No on the shared note-tables partial', async ({
    server
  }) => {
    const { body } = await visit(server, regulator)
    const table = getByRole(panel(body, 'issued'), 'table')
    const dataRow = getAllByRole(table, 'row')[1]

    expect(textOf(getAllByRole(dataRow, 'cell'))[4]).toBe('Yes')
  })

  it('shows a regulator neither a draft note nor a discarded one', async ({
    server
  }) => {
    const { body } = await visit(server, regulator)

    expect(body).not.toContain('note-draft')
    expect(body).not.toContain('note-discarded')
  })

  it('says so in a tab that holds nothing while another holds notes', async ({
    server
  }) => {
    vi.mocked(fetchPrnListDetails).mockResolvedValue({
      ...details,
      packagingRecyclingNotes: [aNote({ status: 'awaiting_authorisation' })]
    })

    const { body } = await visit(server, regulator)

    expect(getAllByRole(panel(body, 'awaiting-action'), 'table')).toHaveLength(
      1
    )
    expect(panel(body, 'issued').textContent).toContain('have been issued')
    expect(panel(body, 'cancelled').textContent).toContain('cancelled')
  })

  it('drops the tabs entirely where the accreditation has issued nothing', async ({
    server
  }) => {
    vi.mocked(fetchPrnListDetails).mockResolvedValue({
      ...details,
      packagingRecyclingNotes: []
    })

    const { body } = await visit(server, regulator)

    expect(body).not.toContain('govuk-tabs__list')
    expect(documentOf(body).textContent).toContain(
      'This accreditation has issued no PRNs'
    )
  })

  it('names the organisation, the registration and the accreditation', async ({
    server
  }) => {
    const { body } = await visit(server, regulator)

    expect(
      documentOf(body).querySelector('h1 [class^="govuk-caption-"]')
        ?.textContent
    ).toBe('Kirkby Plastics Ltd - REG001234 - A26ER5001180114PL')
  })

  it('reads the details by the numbers and year in the address', async ({
    server
  }) => {
    await visit(server, regulator)

    expect(fetchPrnListDetails).toHaveBeenCalledWith({
      keys,
      credentials: regulator.credentials
    })
  })

  it('heads the notes with the year they belong to', async ({ server }) => {
    const { body } = await visit(server, regulator)

    expect(
      getByRole(documentOf(body), 'heading', { level: 1 }).textContent
    ).toContain('PRNs (2026)')
  })

  it("names an exporter's notes PERNs", async ({ server }) => {
    vi.mocked(fetchPrnListDetails).mockResolvedValue({
      ...details,
      registration: buildRegistrationView()
    })

    const { body } = await visit(server, regulator)

    expect(
      getByRole(documentOf(body), 'heading', { level: 1 }).textContent
    ).toContain('PERNs')
  })

  it('walks back by the breadcrumbs, with no back link', async ({ server }) => {
    const { body } = await visit(server, regulator)
    const document = documentOf(body)
    const crumbs = [
      ...document.querySelectorAll('.govuk-breadcrumbs__list-item')
    ]

    expect(document.querySelector('.govuk-back-link')).toBeNull()

    expect(textOf(crumbs)).toStrictEqual([
      'All organisations',
      'Kirkby Plastics Ltd',
      'Registration details',
      'Accreditation details',
      'PRNs (2026)'
    ])
    expect(
      crumbs.map((crumb) => crumb.querySelector('a')?.getAttribute('href'))
    ).toStrictEqual([
      '/regulators/home',
      organisationPath,
      registrationPath,
      accreditationPath,
      undefined
    ])
  })

  it('shows the unactioned tab, its headings and view links in a new tab once the issuing window has closed', async ({
    server
  }) => {
    vi.mocked(fetchPrnListDetails).mockResolvedValue({
      ...details,
      issuingWindowClosed: true
    })

    const { body } = await visit(server, regulator)
    const awaiting = panel(body, 'awaiting-action')

    expect(
      getByRole(documentOf(body), 'link', { name: 'Unactioned' })
    ).toBeDefined()
    expect(
      textOf(getAllByRole(awaiting, 'heading', { level: 2 }))
    ).toStrictEqual([
      'PRNs that were awaiting authorisation in 2026',
      'PRNs that were awaiting cancellation in 2026'
    ])
    expect(
      getAllByRole(awaiting, 'link').map((link) => link.getAttribute('target'))
    ).toStrictEqual(['_blank', '_blank'])
  })

  it('links each note by number', async ({ server }) => {
    const { body } = await visit(server, regulator)

    expect(body).toContain(`${path}/note-accepted/view`)
  })

  describe('the tonnage summary', () => {
    /**
     * @param {string} body
     * @returns {string[][]}
     */
    const summaryOf = (body) =>
      [
        ...documentOf(body).querySelectorAll(
          '[data-testid="tonnage-summary"] .govuk-summary-list__row'
        )
      ].map((row) => [
        row.querySelector('dt')?.textContent?.trim() ?? '',
        row.querySelector('dd')?.textContent?.trim() ?? ''
      ])

    /**
     * @param {TonnageBand} tonnageBand
     */
    const withNotesInBand = (tonnageBand) => ({
      ...details,
      accreditation: {
        ...details.accreditation,
        prnIssuance: { tonnageBand }
      },
      packagingRecyclingNotes: [
        aNote({ status: 'awaiting_authorisation', tonnage: 10 }),
        aNote({ status: 'awaiting_cancellation', tonnage: 20 }),
        aNote({ status: 'awaiting_acceptance', tonnage: 30 }),
        aNote({ status: 'accepted', tonnage: 40 }),
        aNote({ status: 'cancelled', tonnage: 50 }),
        aNote({ status: 'draft', tonnage: 60 }),
        aNote({ status: 'discarded', tonnage: 70 })
      ]
    })

    it('counts issued notes and those awaiting cancellation as issued, and adds what awaits authorisation', async ({
      server
    }) => {
      vi.mocked(fetchPrnListDetails).mockResolvedValue(
        withNotesInBand('up_to_500')
      )

      const { body } = await visit(server, regulator)

      expect(summaryOf(body)).toStrictEqual([
        ['Current tonnage band', 'Up to 500 tonnes'],
        ['Tonnage issued subtotal', '90'],
        ['Awaiting authorisation', '10'],
        ['Potential issued total', '100 (Remaining: 400)']
      ])
    })

    it('shows how far a band has been overshot', async ({ server }) => {
      vi.mocked(fetchPrnListDetails).mockResolvedValue({
        ...withNotesInBand('up_to_500'),
        packagingRecyclingNotes: [aNote({ status: 'accepted', tonnage: 520 })]
      })

      const { body } = await visit(server, regulator)

      expect(summaryOf(body).at(3)).toStrictEqual([
        'Potential issued total',
        '520 (Remaining: -20)'
      ])
    })

    it('separates thousands in every figure', async ({ server }) => {
      vi.mocked(fetchPrnListDetails).mockResolvedValue({
        ...withNotesInBand('up_to_10000'),
        packagingRecyclingNotes: [
          aNote({ status: 'accepted', tonnage: 7500 }),
          aNote({ status: 'awaiting_authorisation', tonnage: 1250 })
        ]
      })

      const { body } = await visit(server, regulator)

      expect(summaryOf(body).slice(1)).toStrictEqual([
        ['Tonnage issued subtotal', '7,500'],
        ['Awaiting authorisation', '1,250'],
        ['Potential issued total', '8,750 (Remaining: 1,250)']
      ])
    })

    it('shows no remaining tonnage for the band without a limit', async ({
      server
    }) => {
      vi.mocked(fetchPrnListDetails).mockResolvedValue(
        withNotesInBand('over_10000')
      )

      const { body } = await visit(server, regulator)

      expect(summaryOf(body)).toStrictEqual([
        ['Current tonnage band', 'Over 10,000 tonnes'],
        ['Tonnage issued subtotal', '90'],
        ['Awaiting authorisation', '10'],
        ['Potential issued total', '100']
      ])
    })

    it('shows zeros where the accreditation has issued nothing', async ({
      server
    }) => {
      vi.mocked(fetchPrnListDetails).mockResolvedValue({
        ...details,
        packagingRecyclingNotes: []
      })

      const { body } = await visit(server, regulator)

      expect(summaryOf(body).slice(1)).toStrictEqual([
        ['Tonnage issued subtotal', '0'],
        ['Awaiting authorisation', '0'],
        ['Potential issued total', '0 (Remaining: 500)']
      ])
    })
  })

  it('offers none of the operator furniture', async ({ server }) => {
    const { body } = await visit(server, regulator)
    const main = documentOf(body).querySelector('#main-content')

    expect(main?.querySelectorAll('button, form')).toHaveLength(0)
    expect(main?.textContent).not.toContain('available waste balance')
    expect(main?.textContent).not.toContain('Create a')
    expect(main?.textContent).not.toContain('You have not')
  })

  describe('the fork with the operator list', () => {
    beforeEach(({ msw }) => {
      const backendUrl = config.get('eprBackendUrl')

      msw.use(
        http.get(`${backendUrl}${organisationPath}`, () =>
          HttpResponse.json(details.organisation)
        ),
        http.get(`${backendUrl}${organisationPath}/waste-balances/2026`, () =>
          HttpResponse.json({})
        ),
        http.get(`${backendUrl}${path}`, () =>
          HttpResponse.json({ items: [] })
        ),
        http.get(`${backendUrl}${path}/december-prn-eligibility`, () =>
          HttpResponse.json({ mode: 'pool' })
        )
      )
    })

    it('leaves an operator on their own list', async ({ server }) => {
      const { statusCode, body } = await visit(server, operator)

      expect(statusCode).toBe(statusCodes.ok)
      expect(body).not.toContain('data-testid="prns-detailed-view"')
      expect(fetchPrnListDetails).not.toHaveBeenCalled()
    })

    it('leaves a regulator on the operator list with the flag off', async ({
      server
    }) => {
      config.set('featureFlags.regulatorAccess', false)

      const { body } = await visit(server, regulator)

      // The operator list refuses a session linked to no organisation.
      expect(body).not.toContain('data-testid="prns-detailed-view"')
      expect(fetchPrnListDetails).not.toHaveBeenCalled()

      config.set('featureFlags.regulatorAccess', true)
    })
  })
})
