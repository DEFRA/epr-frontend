import Boom from '@hapi/boom'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { answersActivityWindow } from '#server/common/test-helpers/activity-window.js'
import { answersDecemberWasteDeclarationWindow } from '#server/common/test-helpers/december-waste-declaration-window.js'
import { RELEVANT_YEAR_CLOSED } from '#server/prns/helpers/issuing-window-closed.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 * @import { ActivityWindowAnswer } from '#server/common/test-helpers/activity-window.js'
 */

/**
 * When the PRN windows close on their last day.
 * @param {CalendarDate} to
 */
export const prnWindowClosesAt = (to) => `${to}T23:30:00.000Z`

/**
 * Answers the PRN issuing window beside an accreditation's PRNs as the backend
 * does, and records the URL of each request made for it.
 * @param {SetupServer} msw
 * @param {ActivityWindowAnswer} [answer]
 */
export const answersPrnIssuingWindow = (msw, answer) =>
  answersActivityWindow(
    msw,
    {
      type: 'prnIssuingWindows',
      paths: ['/accreditations/:year/packaging-recycling-notes/issuing-window'],
      to: toCalendarDate('2027-01-31'),
      closesAtOn: prnWindowClosesAt
    },
    answer
  )

/**
 * The error the backend client (`fetchJson`) throws once the backend refuses a
 * PRN write because the year's issuing window has closed.
 */
export const issuingWindowClosedRefusal = () => {
  const refusal = Boom.boomify(
    new Error('Failed to fetch from backend: 409 Conflict'),
    { statusCode: statusCodes.conflict }
  )
  Object.assign(refusal.output, {
    payload: { errors: [{ status: '409', code: RELEVANT_YEAR_CLOSED }] }
  })
  return refusal
}

/**
 * The backend's 409 body once a PRN write is refused because the year's
 * issuing window has closed.
 */
export const issuingWindowClosedBody = {
  errors: [
    {
      status: '409',
      code: RELEVANT_YEAR_CLOSED,
      title: 'PRN issuing for this year has closed',
      meta: {
        reason: 'deadlinePassed',
        period: { to: '2027-01-31', closesAt: '2027-01-31T23:30:00.000Z' }
      }
    }
  ]
}

/**
 * Answers both PRN windows open, as the backend does within the year.
 * @param {SetupServer} msw
 */
export const answersPrnWindowsOpen = (msw) => {
  answersPrnIssuingWindow(msw)
  answersDecemberWasteDeclarationWindow(msw)
}
