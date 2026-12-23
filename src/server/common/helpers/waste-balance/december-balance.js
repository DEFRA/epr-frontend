import {
  isActivityWindowOpen,
  readActivityWindowOrNone
} from '#server/common/helpers/activity-window.js'
import { decemberWasteDeclarationWindowAddress } from '#server/prns/december-waste-declaration-window.js'
import { fetchDecemberPrnEligibility } from '#server/prns/helpers/fetch-december-prn-eligibility.js'
import {
  DECEMBER_WASTE_CONTROL,
  showsDecemberPool
} from '#server/prns/helpers/december-waste-control.js'

/** @import { BackendToken } from '#server/common/helpers/backend-token.js' */
/** @import { TypedLogger } from '#server/common/helpers/logging/logger.js' */
/** @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js' */
/** @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js' */
/** @import { DecemberPool } from '#server/prns/helpers/december-waste-control.js' */

/**
 * @typedef {{ december: number, nonDecember: number, total: number }} DecemberBalanceBreakdown
 */

/**
 * @typedef {{
 *   keys: AccreditationKeys,
 *   backendToken: BackendToken,
 *   logger: TypedLogger
 * }} DecemberPoolRead
 */

/**
 * Whether the accreditation's type accrues a December pool: an exporter or a
 * reprocessor on input (`mode: 'pool'`). A failed eligibility read falls back
 * to no pool rather than failing the page, the breakdown being display-only.
 * @param {DecemberPoolRead} params
 * @returns {Promise<boolean>}
 */
const hasDecemberPoolOf = async ({ keys, backendToken, logger }) => {
  try {
    const { mode } = await fetchDecemberPrnEligibility(keys, backendToken)

    return mode === DECEMBER_WASTE_CONTROL.selectPool
  } catch (error) {
    logger.error({
      message: 'Failed to fetch December PRN eligibility',
      err: error
    })
    return false
  }
}

/**
 * Whether December waste can be declared today. A window the backend cannot
 * serve counts as closed, the breakdown being display-only.
 * @param {DecemberPoolRead} params
 * @returns {Promise<boolean>}
 */
const isDeclarationWindowOpenOf = async ({ keys, backendToken, logger }) => {
  const { organisationNumber, registrationNumber, year } = keys

  return isActivityWindowOpen(
    await readActivityWindowOrNone(
      decemberWasteDeclarationWindowAddress({
        keys: { organisationNumber, registrationNumber },
        year
      }),
      { backendToken, logger },
      {
        message: 'Failed to read the December waste declaration window',
        event: {
          action: 'read_december_waste_declaration_window',
          reason: `year=${year}`
        }
      }
    )
  )
}

/**
 * The accreditation's December pool and whether December waste can be
 * declared today, both as the backend says.
 * @param {DecemberPoolRead} params
 * @returns {Promise<DecemberPool>}
 */
const readDecemberPool = async (params) => {
  const [hasDecemberPool, isDeclarationWindowOpen] = await Promise.all([
    hasDecemberPoolOf(params),
    isDeclarationWindowOpenOf(params)
  ])

  return { hasDecemberPool, isDeclarationWindowOpen }
}

/**
 * Whether a page breaks the available balance into its December and
 * non-December portions while December waste can be declared (PAE-1921).
 * @param {DecemberPoolRead} params
 * @returns {Promise<boolean>}
 */
const showsDecemberBalance = async (params) =>
  showsDecemberPool(await readDecemberPool(params))

/**
 * Both split figures are served by the backend, which owns the arithmetic.
 * When an accreditation has never accrued December tonnage the backend omits
 * the December fields entirely: there is no December portion, so December reads
 * as zero and the whole available amount is non-December (the eligible-but-
 * empty zero state, which still shows the breakdown rather than dropping it).
 * An unread balance splits into zeros.
 * @param {{
 *   showsDecember: boolean,
 *   wasteBalance: Partial<WasteBalance> | null | undefined
 * }} params
 * @returns {DecemberBalanceBreakdown | null}
 */
function toDecemberBalanceBreakdown({ showsDecember, wasteBalance }) {
  return showsDecember ? decemberBalanceBreakdownOf(wasteBalance) : null
}

/**
 * @param {Partial<WasteBalance> | null | undefined} wasteBalance
 * @returns {DecemberBalanceBreakdown}
 */
function decemberBalanceBreakdownOf(wasteBalance) {
  const total = wasteBalance?.availableAmount ?? 0
  const december = wasteBalance?.decemberAvailableAmount ?? 0
  const nonDecember = wasteBalance?.nonDecemberAvailableAmount ?? total

  return { december, nonDecember, total }
}

export {
  decemberBalanceBreakdownOf,
  readDecemberPool,
  showsDecemberBalance,
  toDecemberBalanceBreakdown
}
