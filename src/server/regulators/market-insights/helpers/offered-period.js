import Boom from '@hapi/boom'

import { offeredYears } from './offered-years.js'
import { closedPeriodOf, reportingPeriodOf } from './reporting-period.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { ReportingPeriod } from './reporting-period.js'
 */

/**
 * The workbook choices, as the `months` query names them: the closed months,
 * or those and the month just ended, before its returns are due. Any choice
 * but the second is the first.
 */
export const WORKBOOK_MONTHS = Object.freeze({
  closed: 'closed',
  includingMonthJustEnded: 'ended'
})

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
 * The months a workbook for the year in the address covers: those whose
 * returns are all due, unless the regulator chose to take in the month just
 * ended. A 404 for a year not offered.
 * @param {HapiRequest & { params: { year: Year }, query: { months?: string } }} request
 * @returns {ReportingPeriod}
 */
export const offeredWorkbookPeriod = (request) => {
  const year = offeredYearOf(request)

  return request.query.months === WORKBOOK_MONTHS.includingMonthJustEnded
    ? reportingPeriodOf(year)
    : closedPeriodOf(year)
}
