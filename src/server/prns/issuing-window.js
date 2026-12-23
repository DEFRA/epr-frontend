import {
  findTimedActivityWindow,
  isActivityWindowClosed
} from '#server/common/helpers/activity-window.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

/**
 * @typedef {{ keys: RegistrationKeys, year: Year }} PrnIssuingWindowKey
 */

/**
 * The backend serves the window beside the accreditation's PRNs.
 * @param {PrnIssuingWindowKey} key
 * @returns {ActivityWindowAddress}
 */
export const prnIssuingWindowAddress = ({ keys, year }) => ({
  type: 'prnIssuingWindows',
  path: `${registrationPath(keys)}/accreditations/${year}/packaging-recycling-notes/issuing-window`
})

/**
 * The window, or null where the year has no accreditation. A window the
 * backend cannot serve fails the page.
 * @param {PrnIssuingWindowKey} key
 * @param {BackendToken} backendToken
 * @returns {Promise<TimedActivityWindow | null>}
 */
export const findPrnIssuingWindow = (key, backendToken) =>
  findTimedActivityWindow(prnIssuingWindowAddress(key), backendToken)

/**
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 */
export const isIssuingWindowClosed = async (
  { organisationNumber, registrationNumber, year },
  backendToken
) =>
  isActivityWindowClosed(
    await findPrnIssuingWindow(
      { keys: { organisationNumber, registrationNumber }, year },
      backendToken
    )
  )

/**
 * @import { ActivityWindowAddress, TimedActivityWindow } from '#server/common/helpers/activity-window.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { AccreditationKeys, RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
