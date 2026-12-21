/**
 * @import { Brand } from './brand.js'
 */

/**
 * A bare `YYYY-MM-DD` calendar date.
 *
 * Branded, and lifted from the backend helper of the same name, because the
 * fields that carry one are compared lexicographically: a full ISO datetime
 * sorts *after* the bare date for the same day, so an unnormalised value reads
 * as later than it is and silently drops or keeps the wrong records.
 *
 * `toCalendarDate` normalises a stored value without checking it, so a raw
 * string cannot reach a comparison without being normalised on the way in.
 * `isCalendarDate` checks a value the page cannot trust, such as a validation
 * failure from the backend.
 * @typedef {Brand<string, 'CalendarDate'>} CalendarDate
 */

const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The calendar date a stored value names, tolerant of either a bare date or a
 * full ISO datetime — older persisted documents carry the latter, from
 * historical Joi coercion, so a caller cannot know which shape it has. Slicing
 * to the first ten characters means it never has to.
 * @param {string} value
 * @returns {CalendarDate}
 */
export const toCalendarDate = (value) =>
  /** @type {CalendarDate} */ (value.slice(0, 10))

/**
 * The calendar date an instant falls on **in UTC**. Named for the zone because
 * the answer is zone-dependent: half past midnight on a British summer morning
 * is still the previous day in UTC.
 * @param {Date} date
 * @returns {CalendarDate}
 */
export const utcCalendarDate = (date) => toCalendarDate(date.toISOString())

/**
 * Whether the value is a bare date naming a real day.
 * @param {unknown} value
 * @returns {value is CalendarDate}
 */
export const isCalendarDate = (value) => {
  if (typeof value !== 'string' || !BARE_DATE.test(value)) {
    return false
  }
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && utcCalendarDate(date) === value
}

/**
 * @param {CalendarDate} date
 * @param {number} days
 * @returns {CalendarDate}
 */
export const daysBefore = (date, days) => {
  const shifted = new Date(date)
  shifted.setUTCDate(shifted.getUTCDate() - days)
  return utcCalendarDate(shifted)
}

/**
 * @param {CalendarDate} date
 * @returns {CalendarDate}
 */
export const dayBefore = (date) => daysBefore(date, 1)

/**
 * @param {CalendarDate} date
 * @param {CalendarDate} earliest
 */
export const isOnOrAfter = (date, earliest) => date.localeCompare(earliest) >= 0
