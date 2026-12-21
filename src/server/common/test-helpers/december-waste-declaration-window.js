import { statusCodes } from '#server/common/constants/status-codes.js'
import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { answersActivityWindow } from '#server/common/test-helpers/activity-window.js'
import { DECEMBER_WASTE_DECLARATIONS_CLOSED } from '#server/prns/december-waste-declaration-window.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { ActivityWindowAnswer } from '#server/common/test-helpers/activity-window.js'
 */

/**
 * Answers the December waste declaration window beside an accreditation's
 * PRNs as the backend does, and records the URL of each request made for it.
 * @param {SetupServer} msw
 * @param {ActivityWindowAnswer} [answer]
 */
export const answersDecemberWasteDeclarationWindow = (msw, answer) =>
  answersActivityWindow(
    msw,
    {
      type: 'decemberWasteDeclarationWindows',
      paths: [
        '/accreditations/:year/packaging-recycling-notes/december-waste-declaration-window'
      ],
      to: toCalendarDate('2027-01-31')
    },
    answer
  )

/**
 * The error the backend client throws once the backend refuses a December
 * waste declaration because its window has closed.
 */
export const declarationsClosedRefusal = () =>
  Object.assign(new Error('Failed to fetch from backend: 409 Conflict'), {
    output: {
      statusCode: statusCodes.conflict,
      payload: {
        errors: [{ status: '409', code: DECEMBER_WASTE_DECLARATIONS_CLOSED }]
      }
    }
  })
