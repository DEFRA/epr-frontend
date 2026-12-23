import { backend } from '#server/common/helpers/backend-client.js'
import { isAccreditationApproved } from '#server/common/helpers/organisations/accreditation-helpers.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import {
  readDecemberPool,
  toDecemberBalanceBreakdown
} from '#server/common/helpers/waste-balance/december-balance.js'
import { showsDecemberPool } from '#server/prns/helpers/december-waste-control.js'
import { isIssuingWindowClosed } from '#server/prns/issuing-window.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'

/**
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { TypedLogger } from '#server/common/helpers/logging/logger.js'
 * @import { DecemberBalanceBreakdown } from '#server/common/helpers/waste-balance/december-balance.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */

/**
 * `version` is the balance's version as the backend tags it, which the
 * transfer sends back so the backend refuses it if the balance has moved on.
 * @typedef {{
 *   breakdown: DecemberBalanceBreakdown,
 *   tonnage: number,
 *   version: string
 * }} DecemberPartTonne
 */

/**
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 * @returns {Promise<{ body: WasteBalance, version: string }>}
 */
const readBalanceWithVersion = (keys, backendToken) =>
  backend(backendToken).getWithVersion(
    `${accreditationPath(keys)}/waste-balance`
  )

/**
 * The December part-tonne the accreditation could transfer now, with the
 * balance it is part of, or null where the panel would offer no transfer: the
 * accreditation is not approved, or the PRN issuing or December waste window
 * is closed.
 * @param {{ keys: AccreditationKeys, backendToken: BackendToken, logger: TypedLogger }} params
 * @returns {Promise<DecemberPartTonne | null>}
 */
export const readDecemberPartTonne = async (params) => {
  const { keys, backendToken } = params
  const [
    { body, version },
    decemberPool,
    { accreditation },
    issuingWindowClosed
  ] = await Promise.all([
    readBalanceWithVersion(keys, backendToken),
    readDecemberPool(params),
    fetchRequiredAccreditation(keys, backendToken),
    isIssuingWindowClosed(keys, backendToken)
  ])
  const mayTransfer =
    isAccreditationApproved(accreditation) &&
    !issuingWindowClosed &&
    showsDecemberPool(decemberPool)
  const tonnage = body.decemberPartTonne ?? 0
  const breakdown = toDecemberBalanceBreakdown({
    showsDecember: mayTransfer,
    wasteBalance: body
  })

  return breakdown && tonnage > 0 ? { breakdown, tonnage, version } : null
}
