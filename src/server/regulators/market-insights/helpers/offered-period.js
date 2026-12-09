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
 * month the regulator chose, or else to the latest closed month. A 404 for a
 * year not offered.
 *
 * The choice names its last month as a `YYYY-MM` key, so a download covers the
 * months its page named even after the 21st has moved the default. Any month
 * of the year that has ended can be named, and so can December of the year
 * before, which the year's page offers until its first month closes.
 * @param {HapiRequest & { params: { year: Year }, query: { through?: string } }} request
 * @returns {ReportingPeriod}
 */
export const offeredWorkbookPeriod = (request) => {
  const year = offeredYearOf(request)
  const { through } = request.query

  return (
    workbookPeriodsOf(year).find((period) => lastMonthOf(period) === through) ??
    closedPeriodOf(year)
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
