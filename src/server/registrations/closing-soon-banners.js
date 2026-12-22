import { isActivityWindowClosingSoon } from '#server/common/helpers/activity-window.js'
import { formatDate } from '#server/common/helpers/format-date.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { ActivityWindow, ClosingSoonWarning } from '#server/common/helpers/activity-window.js'
 * @import { ActivityWindows } from '#server/common/helpers/read-activity-windows.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { CadenceValue } from '#server/reports/constants.js'
 */

/** @typedef {{ text: string }} ClosingSoonBanner */

/**
 * @typedef {{
 *   year: Year,
 *   noteType: 'PRN' | 'PERN',
 *   noteTypePlural: 'PRNs' | 'PERNs',
 *   cadence: CadenceValue,
 *   localise: HapiRequest['t']
 * }} ClosingSoonWording
 */

/**
 * @typedef {{
 *   windowOf: (activityWindows: ActivityWindows) => ActivityWindow | null,
 *   messageOf: (wording: ClosingSoonWording & { lastDay: string }) => string
 * }} ClosingSoonBannerDefinition
 */

/** @type {ClosingSoonBannerDefinition[]} */
const BANNERS = [
  {
    windowOf: (activityWindows) => activityWindows.prnIssuing,
    messageOf: ({ localise, year, lastDay, noteType, noteTypePlural }) =>
      localise('registrations:prnIssuingClosingSoon', {
        year,
        lastDay,
        noteType,
        noteTypePlural
      })
  },
  {
    windowOf: (activityWindows) => activityWindows.summaryLogUploads,
    messageOf: ({ localise, year, lastDay, cadence }) =>
      localise('registrations:summaryLogUploadsClosingSoon', {
        year,
        lastDay,
        cadence
      })
  }
]

/**
 * A banner for each window whose last day is near.
 * @param {ActivityWindows} activityWindows
 * @param {ClosingSoonWarning} warning
 * @param {ClosingSoonWording} wording
 * @returns {ClosingSoonBanner[]}
 */
export const closingSoonBanners = (activityWindows, warning, wording) =>
  BANNERS.flatMap(({ windowOf, messageOf }) => {
    const window = windowOf(activityWindows)

    return window !== null && isActivityWindowClosingSoon(window, warning)
      ? [
          {
            text: messageOf({
              ...wording,
              lastDay: formatDate(window.period.to)
            })
          }
        ]
      : []
  })
