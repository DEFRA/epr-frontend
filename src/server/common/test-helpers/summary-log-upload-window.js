import { statusCodes } from '#server/common/constants/status-codes.js'
import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { answersActivityWindow } from '#server/common/test-helpers/activity-window.js'
import { SUMMARY_LOG_UPLOADS_CLOSED } from '#server/summary-log-upload/upload-window.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { ActivityWindowAnswer } from '#server/common/test-helpers/activity-window.js'
 */

/**
 * Answers the summary log upload window at both upload addresses as the
 * backend does, and records the URL of each request made for it.
 * @param {SetupServer} msw
 * @param {ActivityWindowAnswer} [answer]
 */
export const answersSummaryLogUploadWindow = (msw, answer) =>
  answersActivityWindow(
    msw,
    {
      type: 'summaryLogUploadWindows',
      paths: [
        '/accreditations/:year/summary-log-upload-window',
        '/summary-log-upload-windows/:year'
      ],
      to: toCalendarDate('2027-02-27')
    },
    answer
  )

/**
 * The error the backend client throws once the backend refuses a write
 * because the year's summary log uploads have closed.
 */
export const uploadsClosedRefusal = () =>
  Object.assign(new Error('Failed to fetch from backend: 409 Conflict'), {
    output: {
      statusCode: statusCodes.conflict,
      payload: {
        errors: [{ status: '409', code: SUMMARY_LOG_UPLOADS_CLOSED }]
      }
    }
  })
