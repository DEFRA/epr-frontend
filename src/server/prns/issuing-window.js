import { readActivityWindowOrNone } from '#server/common/helpers/activity-window.js'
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
 * @param {PrnIssuingWindowKey & { backendToken: BackendToken, logger: TypedLogger }} params
 * @returns {Promise<ActivityWindow | null>}
 */
export const readPrnIssuingWindow = ({ backendToken, logger, ...key }) =>
  readActivityWindowOrNone(
    prnIssuingWindowAddress(key),
    { backendToken, logger },
    {
      message: 'Failed to read the PRN issuing window',
      event: { action: 'read_prn_issuing_window', reason: `year=${key.year}` }
    }
  )

/**
 * @import { ActivityWindow, ActivityWindowAddress } from '#server/common/helpers/activity-window.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { TypedLogger } from '#server/common/helpers/logging/logger.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
