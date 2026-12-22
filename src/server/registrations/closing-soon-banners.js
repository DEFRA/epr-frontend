import { isActivityWindowClosingSoon } from '#server/common/helpers/activity-window.js'
import { formatDate } from '#server/common/helpers/format-date.js'
import { formatTime, UK_TIME_ZONE } from '#server/common/helpers/format-time.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { ClosingSoonWarning } from '#server/common/helpers/activity-window.js'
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
 * A banner for each window whose last day is near.
 * @param {ActivityWindows} activityWindows
 * @param {ClosingSoonWarning} warning
 * @param {ClosingSoonWording} wording
 * @returns {ClosingSoonBanner[]}
 */
export const closingSoonBanners = (
  { prnIssuing, summaryLogUploads },
  warning,
  { localise, year, noteType, noteTypePlural, cadence }
) => {
  /** @type {ClosingSoonBanner[]} */
  const banners = []

  if (prnIssuing && isActivityWindowClosingSoon(prnIssuing, warning)) {
    const { closesAt } = prnIssuing.period

    banners.push({
      text: localise('registrations:prnIssuingClosingSoon', {
        year,
        time: formatTime(closesAt),
        date: formatDate(closesAt, { timeZone: UK_TIME_ZONE }),
        noteType,
        noteTypePlural
      })
    })
  }

  if (
    summaryLogUploads &&
    isActivityWindowClosingSoon(summaryLogUploads, warning)
  ) {
    banners.push({
      text: localise('registrations:summaryLogUploadsClosingSoon', {
        year,
        lastDay: formatDate(summaryLogUploads.period.to),
        cadence
      })
    })
  }

  return banners
}
