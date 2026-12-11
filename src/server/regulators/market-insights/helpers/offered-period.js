import Boom from '@hapi/boom'

import { offeredYears } from './offered-years.js'
import {
  closedPeriodOf,
  lastMonthOf,
  periodsWithin,
  reportingPeriodOf,
  yearBefore
} from './reporting-period.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { ReportingPeriod } from './reporting-period.js'
 */

/**
 * The year in the address, or a 404 for a year not offered.
 * @param {HapiRequest & { params: { year: Year } }} request
 * @returns {Year}
 */
const offeredYearOf = (request) => {
  const { year } = request.params

  if (!offeredYears().includes(year)) {
    throw Boom.notFound()
  }

  return year
}

/**
 * The reporting period of the year in the address, or a 404 for a year not
 * offered.
 * @param {HapiRequest & { params: { year: Year } }} request
 * @returns {ReportingPeriod}
 */
export const offeredPeriod = (request) =>
  reportingPeriodOf(offeredYearOf(request))

/**
 * The months a workbook for the year in the address covers: January to the
 * month just ended where the regulator ticked to include it, or else to the
 * month the page named, or else to the latest closed month. A 404 for a year
 * not offered.
 *
 * Both name their last month as a `YYYY-MM` key, so a download covers the
 * months its page named even after the 21st has moved the default. Any month
 * of the year that has ended can be named, and so can December of the year
 * before, which the year's page offers until its first month closes.
 * @param {HapiRequest & { params: { year: Year }, query: { through?: string, include?: string } }} request
 * @returns {ReportingPeriod}
 */
export const offeredWorkbookPeriod = (request) => {
  const year = offeredYearOf(request)
  const { through, include } = request.query
  const lastMonth = include ?? through

  return (
    workbookPeriodsOf(year).find(
      (period) => lastMonthOf(period) === lastMonth
    ) ?? closedPeriodOf(year)
  )
}

/**
 * Every period a year's workbook can cover.
 * @param {Year} year
 * @returns {ReportingPeriod[]}
 */
const workbookPeriodsOf = (year) => {
  const previous = yearBefore(year)
  const wholeYearBefore = offeredYears().includes(previous)
    ? [reportingPeriodOf(previous)]
    : []

  return [...wholeYearBefore, ...periodsWithin(reportingPeriodOf(year))]
}
