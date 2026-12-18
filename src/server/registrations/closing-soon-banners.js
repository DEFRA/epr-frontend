import { isActivityWindowClosingSoon } from '#server/common/helpers/activity-window.js'
import { formatDate } from '#server/common/helpers/format-date.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { ActivityWindow } from '#server/common/helpers/activity-window.js'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 * @import { ActivityWindows } from '#server/common/helpers/read-activity-windows.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */

/** @typedef {{ text: string }} ClosingSoonBanner */

/**
 * @typedef {{
 *   year: Year,
 *   noteType: 'PRN' | 'PERN',
 *   noteTypePlural: 'PRNs' | 'PERNs',
 *   localise: HapiRequest['t']
 * }} ClosingSoonWording
 */

/**
 * @typedef {{
 *   windowOf: (activityWindows: ActivityWindows) => ActivityWindow | null,
 *   text: (wording: ClosingSoonWording & { lastDay: string }) => string
 * }} ClosingSoonBannerDefinition
 */

/** @type {ClosingSoonBannerDefinition[]} */
const BANNERS = [
  {
    windowOf: (activityWindows) => activityWindows.prnIssuing,
    text: ({ localise, year, lastDay, noteType, noteTypePlural }) =>
      localise('registrations:prnIssuingClosingSoon', {
        year,
        lastDay,
        noteType,
        noteTypePlural
      })
  }
]

/**
 * A banner for each window whose last day is near.
 * @param {ClosingSoonWording & {
 *   activityWindows: ActivityWindows,
 *   today: CalendarDate,
 *   daysBeforeLastDay: number
 * }} params
 * @returns {ClosingSoonBanner[]}
 */
export const closingSoonBanners = ({
  activityWindows,
  today,
  daysBeforeLastDay,
  ...wording
}) =>
  BANNERS.flatMap(({ windowOf, text }) => {
    const window = windowOf(activityWindows)

    return window !== null &&
      isActivityWindowClosingSoon(window, today, daysBeforeLastDay)
      ? [{ text: text({ ...wording, lastDay: formatDate(window.period.to) }) }]
      : []
  })
