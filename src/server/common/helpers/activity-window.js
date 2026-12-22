import Boom from '@hapi/boom'
import Joi from 'joi'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import {
  backend,
  MEDIA_TYPES,
  strictly
} from '#server/common/helpers/backend-client.js'
import {
  daysBefore,
  isCalendarDate,
  isOnOrAfter
} from '#server/common/helpers/calendar-date.js'

/**
 * A window says whether an activity is open for a year, beside the address that
 * writes it (ADR 0064). Every window has the same shape, so pages read any of
 * them the same way.
 */

/**
 * `to` is the last day the window is open, inclusive.
 * @typedef {{ to: CalendarDate }} ActivityWindowPeriod
 */

/**
 * The period of a window that closes part way through its last day. `closesAt`
 * is the first instant refused.
 * @typedef {ActivityWindowPeriod & { closesAt: string }} TimedActivityWindowPeriod
 */

/**
 * @template {ActivityWindowPeriod} Period
 * @typedef {{ status: typeof ACTIVITY_WINDOW_STATUS.OPEN, period: Period }
 *   | { status: typeof ACTIVITY_WINDOW_STATUS.CLOSED, reason: string, period: Period }} WindowOver
 */

/** @typedef {WindowOver<ActivityWindowPeriod>} ActivityWindow */

/** @typedef {WindowOver<TimedActivityWindowPeriod>} TimedActivityWindow */

/**
 * @typedef {{ path: string, type: string }} ActivityWindowAddress
 */

const calendarDate = Joi.string().custom((value, helpers) =>
  isCalendarDate(value) ? value : helpers.error('any.invalid')
)

/** @type {Joi.ObjectSchema<ActivityWindowPeriod>} */
const periodSchema = Joi.object({ to: calendarDate.required() })

/** @type {Joi.ObjectSchema<TimedActivityWindowPeriod>} */
const timedPeriodSchema = Joi.object({
  to: calendarDate.required(),
  closesAt: Joi.string().isoDate().required()
})

/**
 * @template {ActivityWindowPeriod} Period
 * @param {string} type
 * @param {Joi.ObjectSchema<Period>} period
 * @returns {Joi.ObjectSchema<{ data: { attributes: WindowOver<Period> } }>}
 */
const windowDocumentSchema = (type, period) =>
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
        period: period.required()
      }).required()
    }).required()
  }).prefs({ allowUnknown: true })

/**
 * @template {ActivityWindowPeriod} Period
 * @param {ActivityWindowAddress} address
 * @param {BackendToken} backendToken
 * @param {Joi.ObjectSchema<Period>} period
 * @returns {Promise<WindowOver<Period> | null>}
 */
const findWindow = async ({ path, type }, backendToken, period) => {
  try {
    const { data } = await backend(backendToken).get(path, {
      accept: MEDIA_TYPES.jsonApi,
      parse: strictly(windowDocumentSchema(type, period))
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
 * The window at a backend address, or null where the backend has none: the
 * registration has no standing in the year.
 * @param {ActivityWindowAddress} address
 * @param {BackendToken} backendToken
 * @returns {Promise<ActivityWindow | null>}
 */
export const findActivityWindow = (address, backendToken) =>
  findWindow(address, backendToken, periodSchema)

/**
 * As `findActivityWindow`, for a window that serves the instant it closes.
 * @param {ActivityWindowAddress} address
 * @param {BackendToken} backendToken
 * @returns {Promise<TimedActivityWindow | null>}
 */
export const findTimedActivityWindow = (address, backendToken) =>
  findWindow(address, backendToken, timedPeriodSchema)

/**
 * The warning logged when a window cannot be read.
 * @typedef {{ message: string, event: { action: string, reason: string } }} ActivityWindowFailureLog
 */

/**
 * The window, or null where it cannot be read: one card or banner missing is
 * better than the whole page failing.
 * @param {ActivityWindowAddress} address
 * @param {{ backendToken: BackendToken, logger: TypedLogger }} session
 * @param {ActivityWindowFailureLog} failureLog
 * @returns {Promise<ActivityWindow | null>}
 */
export const readActivityWindowOrNone = async (
  address,
  { backendToken, logger },
  failureLog
) => {
  try {
    return await findActivityWindow(address, backendToken)
  } catch (error) {
    logger.warn({ ...failureLog, err: error })
    return null
  }
}

/**
 * @param {ActivityWindow | null} window
 */
export const isActivityWindowOpen = (window) =>
  window?.status === ACTIVITY_WINDOW_STATUS.OPEN

/**
 * Whether the backend says the window has closed. No window (null) is not a
 * closed one: the activity is refused for some other reason.
 * @param {ActivityWindow | null} window
 */
export const isActivityWindowClosed = (window) =>
  window?.status === ACTIVITY_WINDOW_STATUS.CLOSED

/**
 * When a window starts warning that it is closing.
 * @typedef {{ today: CalendarDate, daysBeforeLastDay: number }} ClosingSoonWarning
 */

/**
 * The first day a window warns that it is closing.
 * @param {ActivityWindow} window
 * @param {number} daysBeforeLastDay
 * @returns {CalendarDate}
 */
export const closingSoonFrom = (window, daysBeforeLastDay) =>
  daysBefore(window.period.to, daysBeforeLastDay)

/**
 * @param {ActivityWindow} window
 * @param {ClosingSoonWarning} warning
 */
export const isActivityWindowClosingSoon = (
  window,
  { today, daysBeforeLastDay }
) =>
  isActivityWindowOpen(window) &&
  isOnOrAfter(today, closingSoonFrom(window, daysBeforeLastDay))

/**
 * The JSON:API errors a backend refusal was answered with, or none for any
 * other error.
 * @param {{ output?: { payload?: unknown } }} error
 * @returns {{ code?: string }[]}
 */
const refusalErrorsOf = (error) => {
  const payload = error.output?.payload

  return typeof payload === 'object' &&
    payload !== null &&
    'errors' in payload &&
    Array.isArray(payload.errors)
    ? payload.errors
    : []
}

/**
 * Whether the backend refused the request with JSON:API errors.
 * @param {{ output?: { payload?: unknown } }} error
 */
export const isBackendRefusal = (error) => refusalErrorsOf(error).length > 0

/**
 * Whether a backend refusal is the JSON:API one with that code.
 * @param {{ output?: { payload?: unknown } }} error
 * @param {string} code
 */
export const isBackendRefusalWithCode = (error, code) =>
  refusalErrorsOf(error)[0]?.code === code

/**
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 * @import { TypedLogger } from '#server/common/helpers/logging/logger.js'
 */
