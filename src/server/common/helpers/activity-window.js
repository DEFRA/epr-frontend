import Boom from '@hapi/boom'
import Joi from 'joi'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import {
  backend,
  MEDIA_TYPES,
  strictly
} from '#server/common/helpers/backend-client.js'
import { isCalendarDate } from '#server/common/helpers/calendar-date.js'
import { notFound } from '#server/common/helpers/logging/cdp-boom.js'

/**
 * A window says whether an activity is open for a year, beside the address that
 * writes it (ADR 0064). Every window has the same shape, so pages gate on any
 * of them the same way.
 */

/**
 * `to` is the last day the window is open, inclusive.
 * @typedef {{ to: CalendarDate }} ActivityWindowPeriod
 */

/**
 * @typedef {{ status: typeof ACTIVITY_WINDOW_STATUS.OPEN, period: ActivityWindowPeriod }
 *   | { status: typeof ACTIVITY_WINDOW_STATUS.CLOSED, reason: string, period: ActivityWindowPeriod }} ActivityWindow
 */

/**
 * @typedef {{ path: string, type: string }} ActivityWindowAddress
 */

/**
 * @typedef {{ address: ActivityWindowAddress, event: CdpBoomEvent }} ActivityWindowGate
 */

const calendarDate = Joi.string().custom((value, helpers) =>
  isCalendarDate(value) ? value : helpers.error('any.invalid')
)

/**
 * @param {string} type
 * @returns {Joi.ObjectSchema<{ data: { attributes: ActivityWindow } }>}
 */
const windowDocumentSchema = (type) =>
  Joi.object({
    data: Joi.object({
      type: Joi.string().valid(type).required(),
      attributes: Joi.object({
        status: Joi.string()
          .valid(...Object.values(ACTIVITY_WINDOW_STATUS))
          .required(),
        reason: Joi.string().when('status', {
          is: ACTIVITY_WINDOW_STATUS.CLOSED,
          then: Joi.required(),
          otherwise: Joi.forbidden()
        }),
        period: Joi.object({
          to: calendarDate.required()
        }).required()
      }).required()
    }).required()
  }).prefs({ allowUnknown: true })

/**
 * The window at a backend address, or null where the backend has none: the
 * registration has no standing in the year.
 * @param {ActivityWindowAddress} address
 * @param {BackendToken} backendToken
 * @returns {Promise<ActivityWindow | null>}
 */
export const findActivityWindow = async ({ path, type }, backendToken) => {
  try {
    const { data } = await backend(backendToken).get(path, {
      accept: MEDIA_TYPES.jsonApi,
      parse: strictly(windowDocumentSchema(type))
    })

    return data.attributes
  } catch (error) {
    if (!Boom.isBoom(error, statusCodes.notFound)) {
      throw error
    }

    return null
  }
}

/**
 * @param {ActivityWindow | null} window
 */
export const isActivityWindowOpen = (window) =>
  window?.status === ACTIVITY_WINDOW_STATUS.OPEN

/**
 * The 404 a page answers once its window has closed.
 * @param {CdpBoomEvent} event
 */
export const activityWindowClosedNotFound = (event) =>
  notFound('Window closed', errorCodes.activityWindowClosed, { event })

/**
 * The 404 a page answers where the backend has no window: the year has not
 * started, or the registration has no standing in it.
 * @param {CdpBoomEvent} event
 */
const activityWindowNotFound = (event) =>
  notFound('Window not found', errorCodes.activityWindowNotFound, { event })

/**
 * Answers 404 unless the window is open.
 * @param {ActivityWindowGate} gated
 * @param {BackendToken} backendToken
 */
export const assertActivityWindowOpen = async (
  { address, event },
  backendToken
) => {
  const window = await findActivityWindow(address, backendToken)

  if (window === null) {
    throw activityWindowNotFound(event)
  }

  if (!isActivityWindowOpen(window)) {
    throw activityWindowClosedNotFound(event)
  }
}

/**
 * The route with a gate ahead of its handler that answers 404 unless its
 * window is open.
 * @template {Partial<HapiServerRoute<HapiRequest>>} R
 * @param {R} route
 * @param {(request: HapiRequest) => ActivityWindowGate} windowOf
 * @returns {R}
 */
export const openWhileActivityWindowOpen = (route, windowOf) => ({
  ...route,
  options: {
    ...route.options,
    pre: [
      ...(route.options?.pre ?? []),
      {
        /**
         * @param {HapiRequest} request
         * @param {ResponseToolkit} h
         */
        method: async (request, h) => {
          await assertActivityWindowOpen(
            windowOf(request),
            request.auth.credentials.backendToken
          )
          return h.continue
        }
      }
    ]
  }
})

/**
 * Whether a backend refusal is the JSON:API one with that code.
 * @param {{ output?: { payload?: unknown } }} error
 * @param {string} code
 */
export const isBackendRefusalWithCode = (error, code) => {
  const payload = error.output?.payload

  return (
    typeof payload === 'object' &&
    payload !== null &&
    'errors' in payload &&
    Array.isArray(payload.errors) &&
    payload.errors[0]?.code === code
  )
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 * @import { CdpBoomEvent } from '#server/common/helpers/logging/cdp-boom.js'
 */
