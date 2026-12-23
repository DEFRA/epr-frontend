import { describe, expect, it, vi } from 'vitest'

import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { NO_ACTIVITY_WINDOWS } from '#server/common/helpers/read-activity-windows.js'
import { toYear } from '#server/common/helpers/year.js'

import { closingSoonBanners } from './closing-soon-banners.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { ActivityWindows } from '#server/common/helpers/read-activity-windows.js'
 */

const prnIssuingOpenUntil31January = {
  ...NO_ACTIVITY_WINDOWS,
  prnIssuing: {
    status: ACTIVITY_WINDOW_STATUS.OPEN,
    period: {
      to: toCalendarDate('2027-01-31'),
      closesAt: '2027-01-31T23:30:00.000Z'
    }
  }
}

/** @param {{ activityWindows: ActivityWindows, today: string }} page */
const bannersFor = ({ activityWindows, today }) => {
  const localise = vi.fn((key, params) => `${key} ${JSON.stringify(params)}`)
  return {
    localise,
    banners: closingSoonBanners(
      activityWindows,
      { today: toCalendarDate(today), daysBeforeLastDay: 14 },
      {
        year: toYear(2026),
        noteType: 'PRN',
        noteTypePlural: 'PRNs',
        cadence: 'monthly',
        localise: /** @type {HapiRequest['t']} */ (
          /** @type {unknown} */ (localise)
        )
      }
    )
  }
}

describe(closingSoonBanners, () => {
  it('warns of the PRN issuing window closing soon, naming when it closes', () => {
    const { banners, localise } = bannersFor({
      activityWindows: prnIssuingOpenUntil31January,
      today: '2027-01-20'
    })

    expect(banners).toHaveLength(1)
    expect(localise).toHaveBeenCalledWith(
      'registrations:prnIssuingClosingSoon',
      {
        year: 2026,
        time: '11:30pm',
        date: '31 January 2027',
        noteType: 'PRN',
        noteTypePlural: 'PRNs'
      }
    )
  })

  it('warns of the summary log upload window closing soon, naming its last day and reporting cadence', () => {
    const { banners, localise } = bannersFor({
      activityWindows: {
        ...NO_ACTIVITY_WINDOWS,
        summaryLogUploads: {
          status: ACTIVITY_WINDOW_STATUS.OPEN,
          period: { to: toCalendarDate('2027-02-27') }
        }
      },
      today: '2027-02-20'
    })

    expect(banners).toHaveLength(1)
    expect(localise).toHaveBeenCalledWith(
      'registrations:summaryLogUploadsClosingSoon',
      { year: 2026, lastDay: '27 February 2027', cadence: 'monthly' }
    )
  })

  it('warns of nothing while no window is closing soon', () => {
    const { banners } = bannersFor({
      activityWindows: prnIssuingOpenUntil31January,
      today: '2027-01-10'
    })

    expect(banners).toStrictEqual([])
  })

  it('warns of nothing where the year has no PRN issuing window', () => {
    const { banners } = bannersFor({
      activityWindows: NO_ACTIVITY_WINDOWS,
      today: '2027-01-20'
    })

    expect(banners).toStrictEqual([])
  })
})
