import { buildPackagingRecyclingNote } from '#server/common/test-helpers/prn-fixtures.js'
import { toYear } from '#server/common/helpers/year.js'
import { config } from '#config/config.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { createMockLocalise } from '#server/test-helpers/localise.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildViewModel } from './build-view-model.js'

/**
 * @import { Accreditation, OrganisationView, RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { ReportingPeriod, ReportListItem } from '#server/reports/helpers/fetch-reporting-periods.js'
 * @import { LedgerEvent } from '#server/common/helpers/waste-balance-ledger/fetch-ledger-events.js'
 * @import { PackagingRecyclingNote } from '#server/prns/helpers/prn-resource.js'
 * @import { TableRow } from './build-view-model.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */

const localise = createMockLocalise({
  'registrations:details:accreditation:breadcrumb': 'Accreditation details',
  'registrations:details:accreditation:heading': 'Accreditation',
  'registrations:details:accreditation:reports:actions': 'Actions',
  'registrations:details:accreditation:reports:dueDate': 'Due date',
  'registrations:details:accreditation:reports:period': 'Period',
  'registrations:details:accreditation:reports:status': 'Status',
  'registrations:details:accreditation:reports:submissionDate':
    'Submission date',
  'registrations:details:accreditation:prns:action': 'Action',
  'registrations:details:accreditation:prns:date': 'Date',
  'registrations:details:accreditation:prns:recipient':
    'Producer or compliance scheme',
  'registrations:details:accreditation:prns:status': 'Status',
  'registrations:details:accreditation:prns:tonnage': 'Tonnage',
  'registrations:details:accreditation:prns:view': 'View',
  'registrations:details:accreditation:prns:heading': '{{noteTypePlural}}',
  'registrations:details:accreditation:prns:none':
    'This accreditation has issued no {{noteTypePlural}}.',
  'prns:list:status:accepted': 'Accepted',
  'prns:list:status:awaitingAuthorisation': 'Awaiting authorisation',
  'registrations:details:accreditation:summary:number': 'Accreditation number',
  'registrations:details:accreditation:summary:status': 'Accreditation status',
  'registrations:details:accreditation:summary:wasteBalanceAvailable':
    'Waste balance available (tonnes)',
  'registrations:details:accreditation:summary:decemberWasteBalance':
    'December waste balance (tonnes)',
  'registrations:details:accreditation:summary:nonDecemberWasteBalance':
    'Non-December waste balance (tonnes)',
  'registrations:details:accreditation:summary:wasteRecords':
    'Latest waste record CSV',
  'registrations:details:accreditation:summary:download': 'Download',
  'registrations:details:accreditation:summary:latestSummaryLog':
    'Latest summary log',
  'registrations:details:accreditation:summary:tonnageBand':
    'Current tonnage band',
  'registrations:details:accreditation:tonnageBands:up_to_5000':
    'Up to 5,000 tonnes',
  'registrations:details:allOrganisations': 'All organisations',
  'registrations:details:current': 'Current',
  'registrations:details:heading': 'Registration details',
  'registrations:details:period': '{{from}} to {{to}}',
  'waste-balance-ledger:events.prn-issued': '{{noteType}} issued',
  'waste-balance-ledger:events.summary-log-submitted': 'Summary log submitted',
  'waste-balance-ledger:systemActor': 'System',
  'waste-balance-ledger:table.noMovement': 'N/A',
  'waste-balance-ledger:actionView': 'View',
  'reports:actionView': 'View',
  'reports:months.7': 'July',
  'reports:months.8': 'August',
  'reports:months.6': 'June',
  'reports:quarterlyPeriod': 'Quarter {{number}}, {{year}}',
  'reports:statusOverdue': 'Overdue',
  'reports:statusResubmitted': 'Resubmitted',
  'reports:statusSubmitted': 'Submitted'
})

/** @type {(path: string) => string} */
const localiseUrl = (path) => path

const keys = {
  organisationNumber: toOrganisationNumber('500118'),
  registrationNumber: toRegistrationNumber('R26ER5001180041PL'),
  year: toYear(2026)
}
const registrationPath = '/organisations/500118/registrations/R26ER5001180041PL'
const accreditationPath = `${registrationPath}/accreditations/2026`

/** @type {OrganisationView} */
const organisation = {
  organisationNumber: toOrganisationNumber('500118'),
  name: 'Kirkby Plastics Ltd',
  displayName: 'Kirkby Plastics Ltd',
  status: { current: 'active' },
  submittedToRegulator: { code: 'ea' },
  registrations: {}
}

/**
 * @param {Partial<RegistrationView>} [overrides]
 * @returns {RegistrationView}
 */
const aRegistration = (overrides) =>
  /** @type {RegistrationView} */ (
    /** @type {unknown} */ ({
      status: { current: 'approved', timeline: [] },
      standingByDate: {
        2026: {
          '2026-01-01': { standing: 'registeredOnly' },
          '2026-07-01': { standing: 'accredited' }
        }
      },
      validFrom: '2026-01-01',
      material: 'plastic',
      wasteProcessingType: 'reprocessor',
      accreditations: {},
      ...overrides
    })
  )

/**
 * @param {Partial<Accreditation>} [overrides]
 * @returns {Accreditation}
 */
const anAccreditation = (overrides) => ({
  accreditationNumber: toAccreditationNumber('A26ER5001180114PL'),
  prns: { open: true },
  prnIssuance: { tonnageBand: 'up_to_5000' },
  status: {
    current: 'approved',
    timeline: [{ status: 'approved', at: '2026-07-01T09:00:00.000Z' }]
  },
  ...overrides
})

const aWasteBalance = { amount: 1234.5, availableAmount: 987.25 }

/**
 * @param {Partial<ReportingPeriod>} [overrides]
 * @returns {ReportingPeriod}
 */
const aPeriod = (overrides) =>
  /** @type {ReportingPeriod} */ (
    /** @type {unknown} */ ({
      year: toYear(2026),
      period: 8,
      submissionNumber: 1,
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      dueDate: '2026-09-20',
      periodStatus: 'submitted',
      report: { submittedAt: '2026-09-15T15:09:00.000Z' },
      ...overrides
    })
  )

/** @type {ReportingPeriod[]} */
const noPeriods = []

/** @type {LedgerEvent} */
const prnIssued = {
  kind: 'prn-issued',
  createdAt: '2026-02-15T15:09:00.000Z',
  createdBy: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
  prn: { id: 'prn-001', prnNumber: '240000123', tonnage: 12.5 },
  balance: {
    opening: { total: 100, available: 87.5 },
    closing: { total: 87.5, available: 87.5 }
  }
}

/** @type {LedgerEvent} */
const summaryLogSubmitted = {
  kind: 'summary-log-submitted',
  createdAt: '2026-01-04T09:00:00.000Z',
  createdBy: { id: 'system' },
  summaryLog: { id: 'log-1', creditTotal: 100 },
  balance: {
    opening: { total: 0, available: 0 },
    closing: { total: 100, available: 100 }
  }
}

/**
 * @param {Partial<Accreditation>} [accreditationOverrides]
 * @param {Partial<RegistrationView>} [registrationOverrides]
 * @param {WasteBalance | null} [wasteBalance]
 * @param {ReportingPeriod[]} [reportingPeriods]
 * @param {LedgerEvent[] | null} [ledgerEvents]
 * @param {PackagingRecyclingNote[]} [packagingRecyclingNotes]
 * @param {Year[]} [wasteRecordYears]
 */
const build = (
  accreditationOverrides,
  registrationOverrides,
  wasteBalance = aWasteBalance,
  reportingPeriods = noPeriods,
  ledgerEvents = null,
  packagingRecyclingNotes = [],
  wasteRecordYears = [toYear(2026)]
) =>
  buildViewModel({
    keys,
    organisation,
    registration: aRegistration(registrationOverrides),
    accreditation: anAccreditation(accreditationOverrides),
    wasteBalance,
    showsDecember: false,
    reportingPeriods,
    ledgerEvents,
    packagingRecyclingNotes,
    wasteRecordYears,
    localise,
    localiseUrl
  })

/**
 * The summary rows within the December waste window.
 * @param {WasteBalance | null} wasteBalance
 */
const decemberSummaryRows = (wasteBalance) =>
  buildViewModel({
    keys,
    organisation,
    registration: aRegistration(),
    accreditation: anAccreditation(),
    wasteBalance,
    showsDecember: true,
    reportingPeriods: noPeriods,
    ledgerEvents: null,
    packagingRecyclingNotes: [],
    wasteRecordYears: [],
    localise,
    localiseUrl
  }).summaryRows

/**
 * @param {Partial<PackagingRecyclingNote> & { status: string }} note
 * @returns {PackagingRecyclingNote}
 */
const aNote = (note) =>
  buildPackagingRecyclingNote({
    id: 'prn-001',
    issuedToOrganisation: { id: 'org-9', name: 'Radar Compliance PLC' },
    createdAt: '2026-01-26T09:00:00.000Z',
    ...note
  })

/**
 * @param {PackagingRecyclingNote[]} notes
 */
const prnsOf = (notes) =>
  build(undefined, undefined, aWasteBalance, noPeriods, null, notes).prns

/**
 * @param {LedgerEvent[] | null} ledgerEvents
 * @param {Partial<RegistrationView>} [registrationOverrides]
 */
const ledgerOf = (ledgerEvents, registrationOverrides) =>
  build(
    undefined,
    registrationOverrides,
    aWasteBalance,
    noPeriods,
    ledgerEvents
  ).ledger

/**
 * @param {ReportingPeriod[]} reportingPeriods
 * @returns {TableRow[]}
 */
const reportRows = (reportingPeriods) =>
  build(undefined, undefined, aWasteBalance, reportingPeriods).reports.rows

describe('the accreditation details view model', () => {
  it('names the organisation, the registration and the accreditation in the caption', () => {
    expect(build().caption).toBe(
      'Kirkby Plastics Ltd - R26ER5001180041PL - A26ER5001180114PL'
    )
  })

  it('knows an organisation by its display name', () => {
    const model = buildViewModel({
      keys,
      organisation: { ...organisation, displayName: 'Kirkby Recycling' },
      registration: aRegistration(),
      accreditation: anAccreditation(),
      wasteBalance: aWasteBalance,
      showsDecember: false,
      reportingPeriods: [],
      ledgerEvents: null,
      packagingRecyclingNotes: [],
      wasteRecordYears: [],
      localise,
      localiseUrl
    })

    expect(model.caption).toContain('Kirkby Recycling')
  })

  it('starts the period on its first accredited day, ending it on 31 December', () => {
    expect(build().period).toBe('1 July to 31 December 2026')
  })

  it('starts the period on 1 January when accredited going into the year', () => {
    expect(
      build(
        {},
        {
          standingByDate: {
            2026: { '2026-01-01': { standing: 'accredited' } }
          }
        }
      ).period
    ).toBe('1 January to 31 December 2026')
  })

  it('ends the period the day before the accreditation was last cancelled', () => {
    expect(
      build(
        {},
        {
          standingByDate: {
            2026: {
              '2026-07-01': { standing: 'accredited' },
              '2026-09-10': { standing: 'registeredOnly' }
            }
          }
        }
      ).period
    ).toBe('1 July to 9 September 2026')
  })

  it('ends the period on 31 December when reinstated after a cancellation', () => {
    expect(
      build(
        {},
        {
          standingByDate: {
            2026: {
              '2026-03-01': { standing: 'accredited' },
              '2026-05-10': { standing: 'registeredOnly' },
              '2026-06-01': { standing: 'accredited' }
            }
          }
        }
      ).period
    ).toBe('1 March to 31 December 2026')
  })

  it('shows the status as a tag, then the number, the available balance, the tonnage band and the latest summary log', () => {
    expect(build().summaryRows).toStrictEqual([
      {
        key: 'Accreditation status',
        status: { text: 'Approved', classes: 'govuk-tag--green' }
      },
      { key: 'Accreditation number', value: 'A26ER5001180114PL' },
      { key: 'Waste balance available (tonnes)', value: '987.25' },
      { key: 'Current tonnage band', value: 'Up to 5,000 tonnes' },
      { key: 'Latest summary log', value: '' }
    ])
  })

  it('shows the tonnage band beneath the December and non-December balances', () => {
    expect(decemberSummaryRows(null).at(4)).toStrictEqual({
      key: 'Current tonnage band',
      value: 'Up to 5,000 tonnes'
    })
  })

  it("offers the workbook of the ledger's newest summary log", () => {
    const ledgerEvents = [
      summaryLogSubmitted,
      { ...summaryLogSubmitted, summaryLog: { id: 'log-2', creditTotal: 150 } },
      prnIssued
    ]

    expect(
      build(undefined, undefined, aWasteBalance, noPeriods, ledgerEvents)
        .summaryRows[4]
    ).toStrictEqual({
      key: 'Latest summary log',
      html: `<a href="${registrationPath}/summary-logs/files/log-2/download" class="govuk-link">Download</a>`
    })
  })

  it('leaves the latest summary log blank when none has been submitted', () => {
    expect(
      build(undefined, undefined, aWasteBalance, noPeriods, [prnIssued])
        .summaryRows[4]
    ).toStrictEqual({ key: 'Latest summary log', value: '' })
  })

  it('shows a balance of nothing as zero rather than as blank', () => {
    expect(
      build(undefined, undefined, { amount: 0, availableAmount: 0 })
        .summaryRows[2]
    ).toStrictEqual({
      key: 'Waste balance available (tonnes)',
      value: '0.00'
    })
  })

  it('shows the balance as zero when it could not be read', () => {
    expect(build(undefined, undefined, null).summaryRows[2]).toStrictEqual({
      key: 'Waste balance available (tonnes)',
      value: '0.00'
    })
  })

  describe('within the December waste window', () => {
    it('splits the available balance into December and non-December balances', () => {
      expect(
        decemberSummaryRows({
          amount: 600,
          availableAmount: 500.5,
          decemberAvailableAmount: 120.25,
          nonDecemberAvailableAmount: 380.25
        }).slice(2, 4)
      ).toStrictEqual([
        { key: 'December waste balance (tonnes)', value: '120.25' },
        { key: 'Non-December waste balance (tonnes)', value: '380.25' }
      ])
    })

    it('shows the whole balance as non-December before any December waste accrues', () => {
      expect(
        decemberSummaryRows({ amount: 600, availableAmount: 500.5 }).slice(2, 4)
      ).toStrictEqual([
        { key: 'December waste balance (tonnes)', value: '0.00' },
        { key: 'Non-December waste balance (tonnes)', value: '500.50' }
      ])
    })

    it('splits a balance that could not be read into zeros', () => {
      expect(decemberSummaryRows(null).slice(2, 4)).toStrictEqual([
        { key: 'December waste balance (tonnes)', value: '0.00' },
        { key: 'Non-December waste balance (tonnes)', value: '0.00' }
      ])
    })
  })

  it('holds no waste records row while the download is dark', () => {
    expect(build().summaryRows.map((row) => row.key)).not.toContain(
      'Latest waste record CSV'
    )
  })

  describe('with the waste records download lit', () => {
    beforeAll(() => {
      config.set('featureFlags.wasteRecordsDownload', true)
    })

    afterAll(() => {
      config.set('featureFlags.wasteRecordsDownload', false)
    })

    it('offers the latest waste records beneath the latest summary log', () => {
      expect(build().summaryRows.at(5)).toStrictEqual({
        key: 'Latest waste record CSV',
        html: `<a href="${registrationPath}/waste-records/download.csv?year=2026" class="govuk-link">Download</a>`
      })
    })

    it('holds no waste records row for a year the backend does not export', () => {
      expect(
        build(
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          [toYear(2027)]
        ).summaryRows.map((row) => row.key)
      ).not.toContain('Latest waste record CSV')
    })

    it('leaves the five rows above it as they were', () => {
      expect(
        build()
          .summaryRows.slice(0, 5)
          .map((row) => row.key)
      ).toStrictEqual([
        'Accreditation status',
        'Accreditation number',
        'Waste balance available (tonnes)',
        'Current tonnage band',
        'Latest summary log'
      ])
    })
  })

  it('walks back to the registration and the organisation', () => {
    expect(build().breadcrumbs).toStrictEqual([
      { text: 'All organisations', href: '/regulators/home' },
      { text: 'Kirkby Plastics Ltd', href: '/organisations/500118' },
      { text: 'Registration details', href: registrationPath },
      { text: 'Accreditation details' }
    ])
  })
})

describe('the reports table on the accreditation details view model', () => {
  const viewPath = `${registrationPath}/accreditations/2026/reports`

  it('shows a submitted period with the moment it arrived and a way to read it', () => {
    expect(reportRows([aPeriod()])).toStrictEqual([
      [
        { text: 'August, 2026' },
        { text: '20 Sept 2026' },
        { text: '15 Sept 2026, 4:09pm' },
        {
          html: '<strong class="govuk-tag govuk-tag--green">Submitted</strong>'
        },
        {
          html: `<a href="${viewPath}/monthly/8/submissions/1/view" class="govuk-link">View <span class="govuk-visually-hidden">August, 2026</span></a>`,
          classes: 'govuk-!-text-align-right'
        }
      ]
    ])
  })

  it('leaves an unsubmitted period without a submission date and without a link to a report that does not exist', () => {
    expect(
      reportRows([
        aPeriod({ period: 7, periodStatus: 'overdue', report: null })
      ])
    ).toStrictEqual([
      [
        { text: 'July, 2026' },
        { text: '20 Sept 2026' },
        { text: '' },
        { html: '<strong class="govuk-tag govuk-tag--red">Overdue</strong>' },
        { text: '', classes: 'govuk-!-text-align-right' }
      ]
    ])
  })

  it('reads a later submission as resubmitted, from the period rather than from its report', () => {
    const rows = reportRows([
      aPeriod({
        submissionNumber: 2,
        report: /** @type {ReportListItem} */ (
          /** @type {unknown} */ ({
            submittedAt: '2026-09-15T15:09:00.000Z',
            submissionNumber: 1
          })
        )
      })
    ])

    expect(rows[0][3]).toStrictEqual({
      html: '<strong class="govuk-tag govuk-tag--green">Resubmitted</strong>'
    })
  })

  it('leads with the most recent period, whatever order the calendar answered in', () => {
    const rows = reportRows([
      aPeriod({ period: 6 }),
      aPeriod({ period: 8 }),
      aPeriod({ period: 7 })
    ])

    expect(rows.map((row) => row[0])).toStrictEqual([
      { text: 'August, 2026' },
      { text: 'July, 2026' },
      { text: 'June, 2026' }
    ])
  })

  it('shows no rows for an accreditation with no reporting periods', () => {
    expect(reportRows([])).toStrictEqual([])
  })

  it('shows no more than the three most recent periods, and counts what it shows', () => {
    const { reports } = build(undefined, undefined, aWasteBalance, [
      aPeriod({ period: 5 }),
      aPeriod({ period: 7 }),
      aPeriod({ period: 6 }),
      aPeriod({ period: 8 }),
      aPeriod({ period: 4 })
    ])

    expect(reports.count).toBe(3)
    expect(reports.rows.map((row) => row[0])).toStrictEqual([
      { text: 'August, 2026' },
      { text: 'July, 2026' },
      { text: 'June, 2026' }
    ])
  })

  it('counts what there is where fewer periods are owed', () => {
    const { reports } = build(undefined, undefined, aWasteBalance, [
      aPeriod({ period: 7 }),
      aPeriod({ period: 8 })
    ])

    expect(reports.rows).toHaveLength(2)
    expect(reports.count).toBe(2)
  })

  it("points its full list at the accreditation's reports, in the reader's language", () => {
    const { reports } = buildViewModel({
      keys,
      organisation,
      registration: aRegistration(),
      accreditation: anAccreditation(),
      wasteBalance: aWasteBalance,
      showsDecember: false,
      reportingPeriods: [],
      ledgerEvents: null,
      packagingRecyclingNotes: [],
      wasteRecordYears: [],
      localise,
      localiseUrl: (path) => `/cy${path}`
    })

    expect(reports.href).toBe(`/cy${accreditationPath}/reports`)
  })
})

describe('the waste balance ledger on the accreditation details view model', () => {
  const ledgerPath = `${accreditationPath}/waste-balance-ledger`

  /**
   * The backend answers a ledger in append order, so the last is the newest.
   * @param {number} count
   * @returns {LedgerEvent[]}
   */
  const summaryLogsOldestFirst = (count) =>
    Array.from({ length: count }, (_, index) => ({
      ...summaryLogSubmitted,
      createdAt: `2026-01-0${index + 1}T09:00:00.000Z`,
      summaryLog: { id: `log-${index + 1}`, creditTotal: 100 }
    }))

  beforeAll(() => {
    config.set('featureFlags.wasteRecordsDownload', true)
  })

  afterAll(() => {
    config.set('featureFlags.wasteRecordsDownload', false)
  })

  it('offers no ledger where none was read', () => {
    expect(ledgerOf(null)).toBeNull()
  })

  it('offers an empty ledger where nothing has moved the balance yet', () => {
    expect(ledgerOf([])).toStrictEqual({
      count: 0,
      href: ledgerPath,
      rows: []
    })
  })

  it('shows no more than the three most recent events, and counts what it shows', () => {
    const ledger = ledgerOf(summaryLogsOldestFirst(5))

    expect(ledger?.count).toBe(3)
    expect(ledger?.rows.map((row) => row.at(0))).toStrictEqual([
      { text: '5 January 2026, 9:00am' },
      { text: '4 January 2026, 9:00am' },
      { text: '3 January 2026, 9:00am' }
    ])
  })

  it('counts what there is where fewer events have moved the balance', () => {
    const ledger = ledgerOf([summaryLogSubmitted, prnIssued])

    expect(ledger?.rows).toHaveLength(2)
    expect(ledger?.count).toBe(2)
  })

  it("points its full list at the accreditation's ledger, in the reader's language", () => {
    const { ledger } = buildViewModel({
      keys,
      organisation,
      registration: aRegistration(),
      accreditation: anAccreditation(),
      wasteBalance: aWasteBalance,
      showsDecember: false,
      reportingPeriods: [],
      ledgerEvents: [],
      packagingRecyclingNotes: [],
      wasteRecordYears: [],
      localise,
      localiseUrl: (path) => `/cy${path}`
    })

    expect(ledger?.href).toBe(`/cy${ledgerPath}`)
  })

  it('reads the events newest first, each with what it moved, the balance it left and its actor', () => {
    expect(ledgerOf([summaryLogSubmitted, prnIssued])?.rows).toStrictEqual([
      [
        { text: '15 February 2026, 3:09pm' },
        { html: 'PRN issued<br>\n240000123' },
        { text: 'N/A', format: 'numeric' },
        { text: '87.50', format: 'numeric' },
        { text: 'Ada Lovelace (ada@example.com)' },
        {
          html: `<a href="${accreditationPath}/packaging-recycling-notes/prn-001/view" class="govuk-link">View <span class="govuk-visually-hidden">240000123</span></a>`,
          classes: 'govuk-!-text-align-right'
        }
      ],
      [
        { text: '4 January 2026, 9:00am' },
        { text: 'Summary log submitted' },
        { text: '+100.00', format: 'numeric' },
        { text: '100.00', format: 'numeric' },
        { text: 'System' },
        {
          html: `<a href="${registrationPath}/summary-logs/files/log-1/download" class="govuk-link">waste-balance-ledger:actionDownload <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a><br>\n<a href="${registrationPath}/summary-logs/files/log-1/download.csv" class="govuk-link">waste-balance-ledger:actionDownloadCsv <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a>`,
          classes: 'govuk-!-text-align-right'
        }
      ]
    ])
  })

  it('offers the workbook alone while the records are dark', () => {
    config.set('featureFlags.wasteRecordsDownload', false)
    const cell = ledgerOf([summaryLogSubmitted])?.rows.at(0)?.at(5)
    config.set('featureFlags.wasteRecordsDownload', true)

    expect(cell).toStrictEqual({
      html: `<a href="${registrationPath}/summary-logs/files/log-1/download" class="govuk-link">waste-balance-ledger:actionDownload <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a>`,
      classes: 'govuk-!-text-align-right'
    })
  })

  describe('the PRNs section', () => {
    const notesPath = `${accreditationPath}/packaging-recycling-notes`

    it('points its detailed view at the notes the accreditation has issued', () => {
      expect(prnsOf([]).href).toBe(notesPath)
    })

    it('names the recipient, the status, the date, the tonnage and a way in', () => {
      const rows = prnsOf([
        aNote({
          id: 'prn-9',
          prnNumber: '240000123',
          status: 'accepted',
          issuedAt: '2026-01-28T09:00:00.000Z',
          tonnage: 20
        })
      ]).rows

      expect(rows).toStrictEqual([
        [
          { text: 'Radar Compliance PLC' },
          {
            html: '<strong class="govuk-tag govuk-tag--green epr-tag--no-max-width">Accepted</strong>'
          },
          { text: '28 Jan 2026' },
          { text: 20 },
          {
            html: `<a href="${notesPath}/prn-9/view" class="govuk-link">View <span class="govuk-visually-hidden">240000123</span></a>`,
            classes: 'govuk-!-text-align-right'
          }
        ]
      ])
    })

    it('dates a note awaiting issue by when it was created, not by a gap', () => {
      const rows = prnsOf([
        aNote({
          status: 'awaiting_authorisation',
          createdAt: '2026-01-26T09:00:00.000Z',
          issuedAt: null
        })
      ]).rows

      expect(rows.at(0)?.at(2)).toStrictEqual({ text: '26 Jan 2026' })
    })

    it('names an unnumbered note by its date, so identical links stay apart', () => {
      const rows = prnsOf([
        aNote({ status: 'awaiting_authorisation', prnNumber: null })
      ]).rows

      expect(rows.at(0)?.at(4)).toStrictEqual({
        html: `<a href="${notesPath}/prn-001/view" class="govuk-link">View <span class="govuk-visually-hidden">26 Jan 2026</span></a>`,
        classes: 'govuk-!-text-align-right'
      })
    })

    it('shows no more than three, newest first, and counts what it shows', () => {
      const issuedOn = (/** @type {string} */ day) =>
        aNote({
          id: `prn-${day}`,
          status: 'accepted',
          issuedAt: `2026-01-${day}T09:00:00.000Z`
        })

      const prns = prnsOf([
        issuedOn('10'),
        issuedOn('20'),
        issuedOn('30'),
        issuedOn('05')
      ])

      expect(prns.count).toBe(3)
      expect(prns.rows.map((row) => row.at(2))).toStrictEqual([
        { text: '30 Jan 2026' },
        { text: '20 Jan 2026' },
        { text: '10 Jan 2026' }
      ])
    })

    it('counts what there is where the accreditation has issued fewer', () => {
      expect(prnsOf([aNote({ status: 'accepted' })]).count).toBe(1)
    })

    it('shows a regulator no draft and no discarded note', () => {
      const prns = prnsOf([
        aNote({ id: 'a', status: 'draft' }),
        aNote({ id: 'b', status: 'discarded' })
      ])

      expect(prns.rows).toStrictEqual([])
      expect(prns.count).toBe(0)
    })
  })
})
