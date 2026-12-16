import { http, HttpResponse } from 'msw'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { MEDIA_TYPES } from '#server/common/helpers/backend-client.js'
import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { SUMMARY_LOG_UPLOADS_CLOSED } from '#server/summary-log-upload/upload-window.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { ActivityWindowStatus } from '#server/common/enums/activity-window-status.js'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 */

const backendRegistrationPath = `${config.get('eprBackendUrl')}/organisations/:organisationNumber/registrations/:registrationNumber`

/**
 * Answers the summary log upload window at both upload addresses as the
 * backend does, and records the URL of each request made for it.
 * @param {SetupServer} msw
 * @param {{ status?: ActivityWindowStatus, to?: CalendarDate, found?: boolean }} [options]
 */
export const answersSummaryLogUploadWindow = (
  msw,
  {
    status = ACTIVITY_WINDOW_STATUS.OPEN,
    to = toCalendarDate('2027-02-27'),
    found = true
  } = {}
) => {
  /** @type {string[]} */
  const requests = []

  /** @type {Parameters<typeof http.get>[1]} */
  const resolver = ({ request, params }) => {
    requests.push(request.url)

    if (!found) {
      return new HttpResponse(null, { status: statusCodes.notFound })
    }

    const self = new URL(request.url).pathname

    return HttpResponse.json(
      {
        data: {
          type: 'summaryLogUploadWindows',
          id: `${params.organisationNumber}/${params.registrationNumber}/${params.year}`,
          attributes: {
            status,
            ...(status === ACTIVITY_WINDOW_STATUS.CLOSED && {
              reason: 'deadlinePassed'
            }),
            period: { to }
          },
          links: { self }
        },
        links: { self }
      },
      { headers: { 'content-type': MEDIA_TYPES.jsonApi } }
    )
  }

  msw.use(
    http.get(
      `${backendRegistrationPath}/accreditations/:year/summary-log-upload-window`,
      resolver
    ),
    http.get(
      `${backendRegistrationPath}/summary-log-upload-windows/:year`,
      resolver
    )
  )

  return requests
}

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
