import { backend } from '#server/common/helpers/backend-client.js'
import {
  readDecemberPool,
  toDecemberBalanceBreakdown
} from '#server/common/helpers/waste-balance/december-balance.js'
import { showsDecemberPool } from '#server/prns/helpers/december-waste-control.js'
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
 * balance it is part of, or null where the panel would offer no transfer.
 * @param {{ keys: AccreditationKeys, backendToken: BackendToken, logger: TypedLogger }} params
 * @returns {Promise<DecemberPartTonne | null>}
 */
export const readDecemberPartTonne = async (params) => {
  const [{ body, version }, decemberPool] = await Promise.all([
    readBalanceWithVersion(params.keys, params.backendToken),
    readDecemberPool(params)
  ])
  const tonnage = body.decemberPartTonne ?? 0
  const breakdown = toDecemberBalanceBreakdown({
    showsDecember: showsDecemberPool(decemberPool),
    wasteBalance: body
  })

  return breakdown && tonnage > 0 ? { breakdown, tonnage, version } : null
}
