import { describe, expect, it } from 'vitest'

/**
 * @import { Localise, TableCell } from './build-ledger-rows.js'
 * @import { PrnEvent, SummaryLogEvent, WasteBalanceTransferEvent } from './fetch-ledger-events.js'
 */

import { buildLedgerRows } from './build-ledger-rows.js'

/**
 * Stands in for `request.t`. It returns the key and its interpolation so a
 * test asserts which copy was chosen without restating the copy itself.
 * @type {Localise}
 */
const localise = (key, values) =>
  values ? `${key}(${JSON.stringify(values)})` : key

/**
 * Stands in for `request.localiseUrl`. It marks the path so a test asserts the
 * link was localised without restating how.
 * @param {string} path
 * @returns {string}
 */
const localiseUrl = (path) => `/en${path}`

/**
 * The ledger of one accreditation, which is the address that carries every id
 * a link to a note needs.
 * @param {Partial<Parameters<typeof buildLedgerRows>[0]>} [overrides]
 * @returns {TableCell[][]}
 */
const buildRows = (overrides = {}) =>
  buildLedgerRows({
    accreditationPath:
      '/organisations/org-1/registrations/reg-1/accreditations/acc-1',
    events: [],
    localise,
    localiseUrl,
    noteType: 'PRN',
    offersCsvDownloads: true,
    offersDownloads: true,
    registrationPath: '/organisations/org-1/registrations/reg-1',
    ...overrides
  })

/**
 * Issuing a note settles an amount the balance was already holding back, so it
 * takes the total down and leaves the available amount where it stood.
 *
 * The note carries no number, which is the state a note is in until it is
 * issued one. A test about a numbered note says so.
 * @param {Partial<PrnEvent>} [overrides]
 * @returns {PrnEvent}
 */
const buildEvent = (overrides = {}) => ({
  kind: 'prn-issued',
  createdAt: '2026-02-15T15:09:00.000Z',
  prn: { id: 'prn-1', prnNumber: null, tonnage: 12.5 },
  balance: {
    opening: { total: 100, available: 87.5 },
    closing: { total: 87.5, available: 87.5 }
  },
  createdBy: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
  ...overrides
})

/**
 * The same event, about a note that has been issued its number.
 * @param {string} [prnNumber]
 * @returns {PrnEvent}
 */
const buildNumberedEvent = (prnNumber = '240000123') =>
  buildEvent({ prn: { id: 'prn-1', prnNumber, tonnage: 12.5 } })

/**
 * Creating a note holds its tonnage back, so the available amount falls by it
 * while the total stands.
 * @param {Partial<PrnEvent>} [overrides]
 * @returns {PrnEvent}
 */
const buildNoteCreatedEvent = (overrides = {}) =>
  buildEvent({
    kind: 'prn-created',
    balance: {
      opening: { total: 100, available: 100 },
      closing: { total: 100, available: 87.5 }
    },
    ...overrides
  })

/**
 * A summary log states its credit where a note states its tonnage, so the
 * two subjects never appear on one event.
 * @param {Partial<SummaryLogEvent>} [overrides]
 * @returns {SummaryLogEvent}
 */
const buildSummaryLogEvent = (overrides = {}) => ({
  kind: 'summary-log-submitted',
  createdAt: '2026-01-04T09:00:00.000Z',
  summaryLog: { id: 'log-1', creditTotal: 40 },
  balance: {
    opening: { total: 60, available: 47.5 },
    closing: { total: 100, available: 87.5 }
  },
  createdBy: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
  ...overrides
})

/**
 * Transferring the December part-tonne moves it between the two waste
 * balances, so neither the total nor the available amount moves.
 * @param {Partial<WasteBalanceTransferEvent>} [overrides]
 * @returns {WasteBalanceTransferEvent}
 */
const buildTransferEvent = (overrides = {}) => ({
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
  createdBy: { id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com' },
  ...overrides
})

/**
 * What each cell of one row holds, whether it holds it as text or as markup.
 * It throws rather than reading through an absent row, so a test that expected
 * a row and got none fails saying so.
 * @param {TableCell[] | undefined} row
 * @returns {string[]}
 */
const cellsOf = (row) => {
  if (!row) {
    throw new Error('expected a row')
  }

  return row.map((cell) => ('text' in cell ? cell.text : cell.html))
}

describe(buildLedgerRows, () => {
  it('reverses the backend append order, so the newest event reads first', () => {
    const rows = buildRows({
      events: [
        buildEvent({ createdAt: '2026-01-01T00:00:00.000Z' }),
        buildEvent({ createdAt: '2026-03-01T00:00:00.000Z' })
      ]
    })

    expect(rows.map((row) => cellsOf(row).at(0))).toStrictEqual([
      '1 March 2026, 12:00am',
      '1 January 2026, 12:00am'
    ])
  })

  it('renders the six columns in order', () => {
    const [row] = buildRows({ events: [buildEvent()] })

    expect(cellsOf(row)).toStrictEqual([
      '15 February 2026, 3:09pm',
      'waste-balance-ledger:events.prn-issued({"noteType":"PRN"})',
      'waste-balance-ledger:table.noMovement',
      '87.50',
      'Ada Lovelace (ada@example.com)',
      '<a href="/en/organisations/org-1/registrations/reg-1/accreditations/acc-1/packaging-recycling-notes/prn-1/view" class="govuk-link">waste-balance-ledger:actionView <span class="govuk-visually-hidden">15 February 2026, 3:09pm</span></a>'
    ])
  })

  it('marks the two number columns numeric, and only those', () => {
    const [row] = buildRows({ events: [buildEvent()] })

    expect(
      row?.map((cell) => ('format' in cell ? cell.format : undefined))
    ).toStrictEqual([
      undefined,
      undefined,
      'numeric',
      'numeric',
      undefined,
      undefined
    ])
  })

  it('states what creating a note took out of the available balance', () => {
    const [row] = buildRows({ events: [buildNoteCreatedEvent()] })

    expect(cellsOf(row).at(2)).toBe('-12.50')
  })

  it('states what a submitted summary log added to the available balance', () => {
    const [row] = buildRows({ events: [buildSummaryLogEvent()] })

    expect(cellsOf(row).at(2)).toBe('+40.00')
  })

  it('says an event that moved the available balance by nothing moved nothing', () => {
    const [row] = buildRows({
      events: [
        buildEvent({
          kind: 'prn-accepted',
          balance: {
            opening: { total: 87.5, available: 87.5 },
            closing: { total: 87.5, available: 87.5 }
          }
        })
      ]
    })

    expect(cellsOf(row).at(2)).toBe('waste-balance-ledger:table.noMovement')
  })

  it('names an unknown kind verbatim rather than showing a missing copy key', () => {
    const [row] = buildRows({
      events: [buildEvent({ kind: 'some-later-kind' })]
    })

    expect(cellsOf(row).at(1)).toBe('some-later-kind')
  })

  it('reads the number of the note under the event it happened to', () => {
    const [row] = buildRows({ events: [buildNumberedEvent()] })

    expect(cellsOf(row).at(1)).toBe(
      'waste-balance-ledger:events.prn-issued({&quot;noteType&quot;:&quot;PRN&quot;})<br>\n240000123'
    )
  })

  it('escapes a note number rather than letting it carry markup into the cell', () => {
    const [row] = buildRows({
      events: [buildNumberedEvent('<script>x</script>')]
    })

    expect(cellsOf(row).at(1)).toContain('&lt;script&gt;x&lt;/script&gt;')
  })

  it('names the event alone where the note has not been given a number', () => {
    const [row] = buildRows({ events: [buildEvent()] })

    expect(cellsOf(row).at(1)).toBe(
      'waste-balance-ledger:events.prn-issued({"noteType":"PRN"})'
    )
  })

  it('names a transfer and states the tonnage it moved between the waste balances', () => {
    const [row] = buildRows({ events: [buildTransferEvent()] })

    expect(cellsOf(row).at(1)).toBe(
      'waste-balance-ledger:events.waste-balance-transferred({&quot;noteType&quot;:&quot;PRN&quot;})<br>\n' +
        'waste-balance-ledger:transferMoved({&quot;tonnage&quot;:&quot;0.25&quot;,' +
        '&quot;from&quot;:&quot;waste-balance-ledger:wasteBalances.december&quot;,' +
        '&quot;to&quot;:&quot;waste-balance-ledger:wasteBalances.nonDecember&quot;})'
    )
  })

  it('says a transfer moved the available balance by nothing', () => {
    const [row] = buildRows({ events: [buildTransferEvent()] })

    expect(cellsOf(row).slice(2, 4)).toStrictEqual([
      'waste-balance-ledger:table.noMovement',
      '20.21'
    ])
  })

  it('offers nothing to open on a transfer', () => {
    const [row] = buildRows({ events: [buildTransferEvent()] })

    expect(cellsOf(row).at(5)).toBe('')
  })

  it('offers a way into the note the event happened to', () => {
    const [row] = buildRows({ events: [buildNumberedEvent()] })

    expect(cellsOf(row).at(5)).toBe(
      '<a href="/en/organisations/org-1/registrations/reg-1/accreditations/acc-1/packaging-recycling-notes/prn-1/view" class="govuk-link">waste-balance-ledger:actionView <span class="govuk-visually-hidden">240000123</span></a>'
    )
  })

  it('offers nothing to open on any event of a note cancelled before issue, which no longer exists to open', () => {
    const rows = buildRows({
      events: [
        buildNoteCreatedEvent(),
        buildEvent({
          kind: 'prn-creation-cancelled',
          createdAt: '2026-02-20T09:00:00.000Z'
        })
      ]
    })

    expect(rows.map((row) => cellsOf(row).at(5))).toStrictEqual(['', ''])
  })

  it('still opens a note the ledger holds no cancellation of', () => {
    const rows = buildRows({
      events: [
        buildNoteCreatedEvent(),
        buildEvent({
          kind: 'prn-creation-cancelled',
          createdAt: '2026-02-20T09:00:00.000Z',
          prn: { id: 'prn-2', prnNumber: null, tonnage: 3 }
        })
      ]
    })

    expect(cellsOf(rows.at(1)).at(5)).toContain(
      '/packaging-recycling-notes/prn-1/view'
    )
  })

  it('aligns the action column with the one above it on the page', () => {
    const rows = buildRows({
      events: [buildNumberedEvent(), buildSummaryLogEvent()]
    })

    expect(rows.map((row) => row.at(5)?.classes)).toStrictEqual([
      'govuk-!-text-align-right',
      'govuk-!-text-align-right'
    ])
  })

  it('names an unnumbered note by when the event happened, so the links stay apart', () => {
    const [row] = buildRows({ events: [buildEvent()] })

    expect(cellsOf(row).at(5)).toContain(
      '<span class="govuk-visually-hidden">15 February 2026, 3:09pm</span>'
    )
  })

  it('offers a summary log its own file rather than a note to open', () => {
    const [row] = buildRows({ events: [buildSummaryLogEvent()] })

    expect(cellsOf(row).at(5)).toBe(
      '<a href="/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-1/download" class="govuk-link">waste-balance-ledger:actionDownload <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a><br>\n<a href="/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-1/download.csv" class="govuk-link">waste-balance-ledger:actionDownloadCsv <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a>'
    )
  })

  // The journey tests read the cell's first anchor, so the workbook leading is
  // an invariant rather than a preference.
  it('offers the workbook before the records', () => {
    const [row] = buildRows({ events: [buildSummaryLogEvent()] })

    const hrefs = [...(cellsOf(row).at(5) ?? '').matchAll(/href="([^"]+)"/g)]

    expect(hrefs.map(([, href]) => href)).toStrictEqual([
      '/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-1/download',
      '/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-1/download.csv'
    ])
  })

  it('offers the workbook alone while the records are not on offer', () => {
    const [row] = buildRows({
      events: [buildSummaryLogEvent()],
      offersCsvDownloads: false
    })

    expect(cellsOf(row).at(5)).toBe(
      '<a href="/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-1/download" class="govuk-link">waste-balance-ledger:actionDownload <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a>'
    )
  })

  it('encodes the note id it adds to the path', () => {
    const [row] = buildRows({
      events: [
        buildEvent({ prn: { id: 'prn/1&', prnNumber: null, tonnage: 1 } })
      ]
    })

    expect(cellsOf(row).at(5)).toContain(
      'href="/en/organisations/org-1/registrations/reg-1/accreditations/acc-1/packaging-recycling-notes/prn%2F1%26/view"'
    )
  })

  it('encodes the file id it adds to each download path', () => {
    const [row] = buildRows({
      events: [
        buildSummaryLogEvent({ summaryLog: { id: 'log/1&', creditTotal: 40 } })
      ]
    })

    const hrefs = [...(cellsOf(row).at(5) ?? '').matchAll(/href="([^"]+)"/g)]

    expect(hrefs.map(([, href]) => href)).toStrictEqual([
      '/en/organisations/org-1/registrations/reg-1/summary-logs/files/log%2F1%26/download',
      '/en/organisations/org-1/registrations/reg-1/summary-logs/files/log%2F1%26/download.csv'
    ])
  })

  it('offers nothing to open on a ledger read without an accreditation', () => {
    const [row] = buildRows({
      accreditationPath: undefined,
      events: [buildNumberedEvent()]
    })

    expect(cellsOf(row).at(5)).toBe('')
  })

  it('names the system where the backfill wrote the event', () => {
    const [row] = buildRows({
      events: [buildEvent({ createdBy: { id: 'system', name: 'backfill' } })]
    })

    expect(cellsOf(row).at(4)).toBe('waste-balance-ledger:systemActor')
  })

  it('names an actor that carries no email by name alone', () => {
    const [row] = buildRows({
      events: [buildEvent({ createdBy: { id: 'rpd', name: 'RPD' } })]
    })

    expect(cellsOf(row).at(4)).toBe('RPD')
  })

  it('names an actor that carries no name by their email alone', () => {
    const [row] = buildRows({
      events: [
        buildEvent({ createdBy: { id: 'user-2', email: 'ada@example.com' } })
      ]
    })

    expect(cellsOf(row).at(4)).toBe('ada@example.com')
  })

  it('leaves Who empty where the actor carries neither a name nor an email', () => {
    const [row] = buildRows({
      events: [buildEvent({ createdBy: { id: 'user-3' } })]
    })

    expect(cellsOf(row).at(4)).toBe('')
  })

  it('returns no rows for a ledger that holds no events', () => {
    expect(buildRows({ events: [] })).toStrictEqual([])
  })

  describe('a ledger that holds no balance', () => {
    /**
     * A registered-only submission, which the backend writes zero-delta.
     * @returns {SummaryLogEvent}
     */
    const buildRegisteredOnlyEvent = () =>
      buildSummaryLogEvent({
        summaryLog: { id: 'log-2', creditTotal: 0 },
        balance: {
          opening: { total: 0, available: 0 },
          closing: { total: 0, available: 0 }
        }
      })

    /**
     * Rows as the registered-only partition builds them: no accreditation.
     * @param {Partial<Parameters<typeof buildLedgerRows>[0]>} [overrides]
     * @returns {TableCell[][]}
     */
    const buildBalanceFreeRows = (overrides = {}) =>
      buildRows({
        accreditationPath: undefined,
        events: [buildRegisteredOnlyEvent()],
        holdsABalance: false,
        ...overrides
      })

    it('drops both balance columns rather than stating a running zero', () => {
      const [row] = buildBalanceFreeRows()

      expect(cellsOf(row)).toStrictEqual([
        '4 January 2026, 9:00am',
        'waste-balance-ledger:events.summary-log-submitted({"noteType":"PRN"})',
        'Ada Lovelace (ada@example.com)',
        '<a href="/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-2/download" class="govuk-link">waste-balance-ledger:actionDownload <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a><br>\n<a href="/en/organisations/org-1/registrations/reg-1/summary-logs/files/log-2/download.csv" class="govuk-link">waste-balance-ledger:actionDownloadCsv <span class="govuk-visually-hidden">4 January 2026, 9:00am</span></a>'
      ])
    })

    // A submission offers its file without an accreditation, which is what a
    // registered-only ledger has none of.
    it('offers both downloads even though the ledger names no accreditation', () => {
      const [row] = buildBalanceFreeRows()

      const cell = cellsOf(row).at(3)

      expect(cell).toContain(
        '/organisations/org-1/registrations/reg-1/summary-logs/files/log-2/download"'
      )
      expect(cell).toContain(
        '/organisations/org-1/registrations/reg-1/summary-logs/files/log-2/download.csv'
      )
    })

    it('marks no column numeric, there being no number left to state', () => {
      const [row] = buildBalanceFreeRows()

      expect(
        row?.map((cell) => ('format' in cell ? cell.format : undefined))
      ).toStrictEqual([undefined, undefined, undefined, undefined])
    })

    it('still states both figures for a ledger that holds a balance', () => {
      const [row] = buildRows({ events: [buildEvent()] })

      expect(cellsOf(row).at(2)).toBe('waste-balance-ledger:table.noMovement')
      expect(cellsOf(row).at(3)).toBe('87.50')
      expect(cellsOf(row)).toHaveLength(6)
    })
  })
})
