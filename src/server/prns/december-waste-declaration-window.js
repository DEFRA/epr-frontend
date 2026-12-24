import {
  findActivityWindow,
  findTimedActivityWindow,
  isActivityWindowOpen
} from '#server/common/helpers/activity-window.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

/**
 * The backend serves the window beside the accreditation's PRNs.
 * @param {{ keys: RegistrationKeys, year: Year }} key
 * @returns {ActivityWindowAddress}
 */
export const decemberWasteDeclarationWindowAddress = ({ keys, year }) => ({
  type: 'decemberWasteDeclarationWindows',
  path: `${registrationPath(keys)}/accreditations/${year}/packaging-recycling-notes/december-waste-declaration-window`
})

/**
 * The window with the instant it closes, or null where the year has no
 * accreditation.
 * @param {{ keys: RegistrationKeys, year: Year }} key
 * @param {BackendToken} backendToken
 * @returns {Promise<TimedActivityWindow | null>}
 */
export const findDecemberWasteDeclarationWindow = (key, backendToken) =>
  findTimedActivityWindow(
    decemberWasteDeclarationWindowAddress(key),
    backendToken
  )

/**
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 */
export const isDecemberWasteDeclarationWindowOpen = async (
  { organisationNumber, registrationNumber, year },
  backendToken
) =>
  isActivityWindowOpen(
    await findActivityWindow(
      decemberWasteDeclarationWindowAddress({
        keys: { organisationNumber, registrationNumber },
        year
      }),
      backendToken
    )
  )

/**
 * @import { ActivityWindowAddress, TimedActivityWindow } from '#server/common/helpers/activity-window.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { AccreditationKeys, RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
