import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { UK_TIME_ZONE } from '#server/common/helpers/format-time.js'
import { toYear } from '#server/common/helpers/year.js'

/**
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */

/**
 * The span of reporting months a page shows: the year it belongs to, the last
 * month of the span as its number, and every month from January to it as
 * `YYYY-MM` keys in calendar order.
 * @typedef {{ year: Year, month: number, months: string[] }} ReportingPeriod
 */

const ukClock = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
  timeZone: UK_TIME_ZONE
})

const monthName = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  timeZone: 'UTC'
})

/** The month a period ending in the year just closed runs through. */
const DECEMBER = 12

/**
 * Names the month a `YYYY-MM` key stands for. The key carries no day, so it is
 * read at the start of the month in UTC and the zone is stated rather than
 * left to the host, which would name the month before it west of Greenwich.
 * @param {string} month
 * @returns {string}
 */
export const nameOf = (month) =>
  monthName.format(new Date(`${month}-01T00:00:00Z`))

/**
 * The reporting period the publication is currently accumulating: January to
 * the last complete month, and the year that month belongs to.
 *
 * A month still running is left out. The published tab stops at the last
 * complete month, so a part-month column sitting unmarked beside whole ones
 * would read as a collapse in supply rather than as days still to come.
 *
 * The year comes from that last complete month rather than from today, which
 * is what carries January. Reading the year off today would empty the page for
 * the whole of January, which is when the analysts are publishing the closing
 * months of the year that has just ended.
 * @returns {ReportingPeriod}
 */
export const reportingPeriodNow = () => periodThroughMonthBefore(ukNow(), 1)

/**
 * The reporting period whose every month has passed its reporting deadline:
 * January to the latest closed month, and the year that month belongs to.
 *
 * Operators have until the 20th of the following month to send their returns,
 * so until 00:01 on the 21st, UK time, the month just ended is left out while
 * its figures are still coming in.
 *
 * As with the reporting period, the year comes from the month rather than from
 * today, which carries the year just ended through to 21 February.
 * @returns {ReportingPeriod}
 */
export const closedPeriodNow = () => {
  const now = ukNow()
  return periodThroughMonthBefore(now, hasPassed(MONTH_CLOSES, now) ? 1 : 2)
}

/**
 * The UK calendar and clock, as numbers.
 * @typedef {{ year: number, month: number, day: number, hour: number, minute: number }} UkNow
 */

/**
 * A month's returns are due by the 20th of the next month, and the month
 * closes at 00:01 on the 21st, as agreed with the Environment Agency.
 */
const MONTH_CLOSES = { day: 21, hour: 0, minute: 1 }

const MONTHS_IN_YEAR = 12
const HOURS_IN_DAY = 24
const MINUTES_IN_HOUR = 60

/** @returns {UkNow} */
const ukNow = () => {
  /** @type {Record<string, string>} */
  const parts = ukClock
    .formatToParts(new Date())
    .reduce((acc, { type, value }) => ({ ...acc, [type]: value }), {})

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute)
  }
}

/**
 * @param {{ day: number, hour: number, minute: number }} moment in a month
 * @returns {number}
 */
const minuteOfMonth = ({ day, hour, minute }) =>
  ((day - 1) * HOURS_IN_DAY + hour) * MINUTES_IN_HOUR + minute

/**
 * @param {{ day: number, hour: number, minute: number }} moment in a month
 * @param {UkNow} now
 */
const hasPassed = (moment, now) => minuteOfMonth(now) >= minuteOfMonth(moment)

/**
 * The year and month a number of months on from another, or back for a
 * negative number.
 * @param {{ year: number, month: number }} from
 * @param {number} months
 * @returns {{ year: number, month: number }}
 */
const monthsOn = ({ year, month }, months) => {
  const monthsSinceYearZero = year * MONTHS_IN_YEAR + (month - 1) + months

  return {
    year: Math.floor(monthsSinceYearZero / MONTHS_IN_YEAR),
    month: (monthsSinceYearZero % MONTHS_IN_YEAR) + 1
  }
}

/**
 * January to the month a number of months before now, in that month's year.
 * @param {UkNow} now
 * @param {number} monthsBefore
 * @returns {ReportingPeriod}
 */
const periodThroughMonthBefore = (now, monthsBefore) => {
  const { year, month } = monthsOn(now, -monthsBefore)
  return periodThrough(toYear(year), month)
}

/**
 * @param {Year} year
 * @param {number} month
 * @returns {ReportingPeriod}
 */
const periodThrough = (year, month) => ({
  year,
  month,
  months: Array.from(
    { length: month },
    (_, index) => `${year}-${twoDigits(index + 1)}`
  )
})

/** @param {number} value */
const twoDigits = (value) => String(value).padStart(2, '0')

/**
 * A year's reporting period: the current one so far, or an earlier one whole.
 * @param {Year} year
 * @returns {ReportingPeriod}
 */
export const reportingPeriodOf = (year) => {
  const now = reportingPeriodNow()
  return year === now.year ? now : periodThrough(year, DECEMBER)
}

/**
 * The `YYYY-MM` key of the last month a period runs through.
 * @param {ReportingPeriod} period
 * @returns {string}
 */
export const lastMonthOf = ({ year, month }) => `${year}-${twoDigits(month)}`

/**
 * @param {Year} year
 * @returns {Year}
 */
export const yearBefore = (year) => toYear(year - 1)

/**
 * Each period from January to a month of another period's year: January
 * alone, then January to February, and so on to that period itself.
 * @param {ReportingPeriod} period
 * @returns {ReportingPeriod[]}
 */
export const periodsWithin = ({ year, month }) =>
  Array.from({ length: month }, (_, index) => periodThrough(year, index + 1))

/**
 * The day the last month of a period closes: its returns are due the day
 * before.
 * @param {ReportingPeriod} period
 * @returns {CalendarDate}
 */
export const closingDateOf = (period) => {
  const after = monthsOn(period, 1)

  return toCalendarDate(
    `${after.year}-${twoDigits(after.month)}-${twoDigits(MONTH_CLOSES.day)}`
  )
}

/**
 * A year's closed period: the latest one so far, or an earlier year whole.
 *
 * A year none of whose months has closed yet, which the new year is until
 * 21 February, takes the year just ended, so its page still offers a workbook
 * with months in it.
 * @param {Year} year
 * @returns {ReportingPeriod}
 */
export const closedPeriodOf = (year) => {
  const now = closedPeriodNow()
  return year < now.year ? periodThrough(year, DECEMBER) : now
}

/**
 * States which months a set of figures covers, in the same words on a page as
 * on the workbook choices, so a regulator holding a page beside a workbook can
 * see whether the two cover the same months.
 * @param {ReportingPeriod} period
 * @param {(key: string, values?: Record<string, string | number>) => string} localise
 * @returns {string}
 */
export const describeReportingPeriod = ({ year, months }, localise) => {
  const [first, ...rest] = months
  const last = rest.at(-1)

  return last === undefined
    ? localise('regulators:marketInsights:period:month', {
        month: nameOf(first),
        year
      })
    : localise('regulators:marketInsights:period:months', {
        from: nameOf(first),
        to: nameOf(last),
        year
      })
}
