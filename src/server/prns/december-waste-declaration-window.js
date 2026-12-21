import {
  findActivityWindow,
  isActivityWindowOpen,
  isBackendRefusalWithCode
} from '#server/common/helpers/activity-window.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

export const DECEMBER_WASTE_DECLARATIONS_CLOSED =
  'december-waste-declarations-closed'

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
 * @param {{ output?: { payload?: unknown } }} error
 */
export const isDecemberWasteDeclarationsClosedRefusal = (error) =>
  isBackendRefusalWithCode(error, DECEMBER_WASTE_DECLARATIONS_CLOSED)

/**
 * @import { ActivityWindowAddress } from '#server/common/helpers/activity-window.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { AccreditationKeys, RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
