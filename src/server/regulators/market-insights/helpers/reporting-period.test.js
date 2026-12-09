import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  closedPeriodNow,
  closedPeriodOf,
  closingDateOf,
  describeReportingPeriod,
  lastMonthOf,
  nameOf,
  periodsWithin,
  reportingPeriodNow,
  reportingPeriodOf,
  yearBefore
} from './reporting-period.js'
import { toYear } from '#server/common/helpers/year.js'

/** @param {string} iso */
const at = (iso) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

/**
 * @param {string} key
 * @param {Record<string, string | number>} [values]
 */
const asKey = (key, values) => `translated:${key}:${JSON.stringify(values)}`

describe(nameOf, () => {
  it('names the month a reporting key stands for', () => {
    expect(nameOf('2026-03')).toBe('March')
  })

  // A key carries no day, so a host west of Greenwich reading it locally would
  // land on the last day of the month before.
  it('names the month the same way west of Greenwich', () => {
    expect(nameOf('2026-01')).toBe('January')
  })
})

describe(reportingPeriodNow, () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs from January to the last complete month', () => {
    at('2026-09-10T09:00:00.000Z')

    expect(reportingPeriodNow()).toStrictEqual({
      year: 2026,
      month: 8,
      months: [
        '2026-01',
        '2026-02',
        '2026-03',
        '2026-04',
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08'
      ]
    })
  })

  it('leaves out the month still running', () => {
    at('2026-02-28T23:59:00.000Z')

    expect(reportingPeriodNow()).toStrictEqual({
      year: 2026,
      month: 1,
      months: ['2026-01']
    })
  })

  // The year comes from the last complete month, not from today, so January
  // shows the year that has just closed in full rather than an empty page.
  it('shows the whole of the year just ended, through January', () => {
    at('2027-01-15T12:00:00.000Z')

    expect(reportingPeriodNow()).toStrictEqual({
      year: 2026,
      month: 12,
      months: [
        '2026-01',
        '2026-02',
        '2026-03',
        '2026-04',
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12'
      ]
    })
  })

  // Half past midnight on 1 July in British Summer Time is still 30 June in
  // UTC, so a host reading the month in UTC would stop the period a month short.
  it('reads the month in UK time rather than UTC', () => {
    at('2026-06-30T23:30:00.000Z')

    expect(reportingPeriodNow().months).toContain('2026-06')
  })
})

describe(reportingPeriodOf, () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs the current reporting year to its last complete month', () => {
    at('2026-04-10T09:00:00.000Z')

    expect(reportingPeriodOf(toYear(2026))).toStrictEqual({
      year: 2026,
      month: 3,
      months: ['2026-01', '2026-02', '2026-03']
    })
  })

  it('runs an earlier year from January to December', () => {
    at('2027-03-10T09:00:00.000Z')

    const period = reportingPeriodOf(toYear(2026))

    expect(period.month).toBe(12)
    expect(period.months).toHaveLength(12)
    expect(period.months.at(-1)).toBe('2026-12')
  })
})

/**
 * The `YYYY-MM` keys from January to a month.
 * @param {number} year
 * @param {number} month
 */
const januaryTo = (year, month) =>
  Array.from(
    { length: month },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`
  )

describe(closedPeriodNow, () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('leaves out the month just ended while its returns are still due', () => {
    at('2026-12-09T12:00:00.000Z')

    expect(closedPeriodNow()).toStrictEqual({
      year: 2026,
      month: 10,
      months: januaryTo(2026, 10)
    })
  })

  it('still leaves it out in the first minute of the 21st', () => {
    at('2026-12-21T00:00:59.000Z')

    expect(closedPeriodNow().month).toBe(10)
  })

  it('takes in the month just ended from 00:01 on the 21st', () => {
    at('2026-12-21T00:01:00.000Z')

    expect(closedPeriodNow()).toStrictEqual({
      year: 2026,
      month: 11,
      months: januaryTo(2026, 11)
    })
  })

  // 00:30 on 21 July in British Summer Time is still 20 July in UTC, so a host
  // reading the deadline in UTC would hold June back for an hour longer.
  it('reads the deadline in UK time rather than UTC', () => {
    at('2026-07-20T23:30:00.000Z')

    expect(closedPeriodNow().month).toBe(6)
  })

  it('runs to November of the year just ended until 21 January', () => {
    at('2027-01-20T23:59:00.000Z')

    expect(closedPeriodNow()).toStrictEqual({
      year: 2026,
      month: 11,
      months: januaryTo(2026, 11)
    })
  })

  it('runs the whole of the year just ended from 21 January until 21 February', () => {
    at('2027-01-21T09:00:00.000Z')
    expect(closedPeriodNow()).toStrictEqual({
      year: 2026,
      month: 12,
      months: januaryTo(2026, 12)
    })

    at('2027-02-20T23:59:00.000Z')
    expect(closedPeriodNow().year).toBe(2026)
  })

  it('moves to the new year from 21 February', () => {
    at('2027-02-21T09:00:00.000Z')

    expect(closedPeriodNow()).toStrictEqual({
      year: 2027,
      month: 1,
      months: ['2027-01']
    })
  })
})

describe(closedPeriodOf, () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs the current reporting year to its latest closed month', () => {
    at('2026-12-09T12:00:00.000Z')

    expect(closedPeriodOf(toYear(2026)).months).toStrictEqual(
      januaryTo(2026, 10)
    )
  })

  it('runs an earlier year from January to December', () => {
    at('2027-03-10T09:00:00.000Z')

    expect(closedPeriodOf(toYear(2026))).toStrictEqual({
      year: 2026,
      month: 12,
      months: januaryTo(2026, 12)
    })
  })

  // No month of the new year has closed, so its page offers the year just
  // ended rather than a workbook with no months in it.
  it('runs a year with no closed month as the whole of the year before it', () => {
    at('2027-02-10T09:00:00.000Z')

    expect(closedPeriodOf(toYear(2027))).toStrictEqual({
      year: 2026,
      month: 12,
      months: januaryTo(2026, 12)
    })
  })
})

describe(yearBefore, () => {
  it('names the year before', () => {
    expect(yearBefore(toYear(2027))).toBe(2026)
  })
})

describe(periodsWithin, () => {
  it('runs from January alone to the whole period', () => {
    expect(
      periodsWithin({
        year: toYear(2026),
        month: 3,
        months: januaryTo(2026, 3)
      }).map(lastMonthOf)
    ).toStrictEqual(['2026-01', '2026-02', '2026-03'])
  })
})

describe(closingDateOf, () => {
  it('closes the last month on the 21st of the month after', () => {
    expect(
      closingDateOf({
        year: toYear(2026),
        month: 11,
        months: januaryTo(2026, 11)
      })
    ).toBe('2026-12-21')
  })

  it('closes December in the January after', () => {
    expect(
      closingDateOf({
        year: toYear(2026),
        month: 12,
        months: januaryTo(2026, 12)
      })
    ).toBe('2027-01-21')
  })
})

describe(lastMonthOf, () => {
  it('keys the last month a period runs through', () => {
    expect(
      lastMonthOf({
        year: toYear(2026),
        month: 3,
        months: ['2026-01', '2026-02', '2026-03']
      })
    ).toBe('2026-03')
  })
})

describe(describeReportingPeriod, () => {
  it('names the first and last month of a period spanning several', () => {
    expect(
      describeReportingPeriod(
        {
          year: toYear(2026),
          month: 3,
          months: ['2026-01', '2026-02', '2026-03']
        },
        asKey
      )
    ).toBe(
      'translated:regulators:marketInsights:period:months:{"from":"January","to":"March","year":2026}'
    )
  })

  it('names the single month a period of one covers', () => {
    expect(
      describeReportingPeriod(
        { year: toYear(2026), month: 1, months: ['2026-01'] },
        asKey
      )
    ).toBe(
      'translated:regulators:marketInsights:period:month:{"month":"January","year":2026}'
    )
  })
})
