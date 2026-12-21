import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { answersActivityWindow } from '#server/common/test-helpers/activity-window.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { ActivityWindowAnswer } from '#server/common/test-helpers/activity-window.js'
 */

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
      to: toCalendarDate('2027-01-31')
    },
    answer
  )
