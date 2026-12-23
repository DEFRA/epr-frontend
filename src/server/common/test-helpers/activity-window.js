import { http, HttpResponse } from 'msw'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { MEDIA_TYPES } from '#server/common/helpers/backend-client.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { ActivityWindowStatus } from '#server/common/enums/activity-window-status.js'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 */

/**
 * How a test's backend answers a window.
 * @typedef {{ status?: ActivityWindowStatus, to?: CalendarDate, found?: boolean, fails?: boolean }} ActivityWindowAnswer
 */

const backendRegistrationPath = `${config.get('eprBackendUrl')}/organisations/:organisationNumber/registrations/:registrationNumber`

/**
 * Answers a window of `type` at each of `paths` under a registration, as the
 * backend does, and records the URL of each request made for it.
 * @param {SetupServer} msw
 * @param {{ type: string, paths: string[], to: CalendarDate, closesAtOn?: (to: CalendarDate) => string }} window
 * @param {ActivityWindowAnswer} [answer]
 * @returns {string[]}
 */
export const answersActivityWindow = (
  msw,
  { type, paths, to: defaultTo, closesAtOn },
  {
    status = ACTIVITY_WINDOW_STATUS.OPEN,
    to = defaultTo,
    found = true,
    fails = false
  } = {}
) => {
  /** @type {string[]} */
  const requests = []

  /** @type {Parameters<typeof http.get>[1]} */
  const resolver = ({ request, params }) => {
    requests.push(request.url)

    if (fails) {
      return new HttpResponse(null, { status: statusCodes.internalServerError })
    }

    if (!found) {
      return new HttpResponse(null, { status: statusCodes.notFound })
    }

    const self = new URL(request.url).pathname

    return HttpResponse.json(
      {
        data: {
          type,
          id: `${params.organisationNumber}/${params.registrationNumber}/${params.year}`,
          attributes: {
            status,
            ...(status === ACTIVITY_WINDOW_STATUS.CLOSED && {
              reason: 'deadlinePassed'
            }),
            period: { to, ...(closesAtOn && { closesAt: closesAtOn(to) }) }
          },
          links: { self }
        },
        links: { self }
      },
      { headers: { 'content-type': MEDIA_TYPES.jsonApi } }
    )
  }

  msw.use(
    ...paths.map((path) =>
      http.get(`${backendRegistrationPath}${path}`, resolver)
    )
  )

  return requests
}
