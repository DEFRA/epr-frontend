import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { DECEMBER_WASTE_CONTROL } from './december-waste-control.js'

/**
 * Contract with the backend: a raise it refuses for want of balance answers
 * 409 with this `code`, and says in `exceededBalance` which balance the
 * tonnage went over.
 */
const INSUFFICIENT_BALANCE_CODE = 'INSUFFICIENT_AVAILABLE_BALANCE'

export const EXCEEDED_BALANCE = Object.freeze(
  /** @type {const} */ ({ pool: 'pool', combined: 'combined' })
)

/** @typedef {(typeof EXCEEDED_BALANCE)[keyof typeof EXCEEDED_BALANCE]} ExceededBalance */

/**
 * @typedef {Boom & {
 *   output: { payload: { code: string, exceededBalance?: string } }
 * }} InsufficientBalanceRefusal
 */

/**
 * @param {unknown} error
 * @returns {error is InsufficientBalanceRefusal}
 */
export const isInsufficientBalanceRefusal = (error) =>
  /** @type {{ output?: { payload?: { code?: unknown } } } | null} */ (error)
    ?.output?.payload?.code === INSUFFICIENT_BALANCE_CODE

/**
 * The tonnage error for a refused raise. In pool mode the operator chose a
 * pot themselves, so the message names that pot, or the total when the
 * combined balance was the lower; otherwise the page shows one balance and
 * the general message fits.
 * @param {(key: string, params?: object) => string} localise
 * @param {{
 *   decemberWasteControlMode: string,
 *   isDecemberWaste?: boolean,
 *   exceededBalance?: string,
 *   noteType: string,
 *   wasteBalance: WasteBalance | null
 * }} refusal
 * @returns {string}
 */
export function insufficientBalanceMessage(
  localise,
  {
    decemberWasteControlMode,
    isDecemberWaste,
    exceededBalance,
    noteType,
    wasteBalance
  }
) {
  if (decemberWasteControlMode !== DECEMBER_WASTE_CONTROL.selectPool) {
    return localise('prns:insufficientBalanceError')
  }

  if (exceededBalance === EXCEEDED_BALANCE.combined) {
    return localise('prns:errors:insufficientTotalBalance', {
      noteType,
      balance: formatTonnage(wasteBalance?.availableAmount)
    })
  }

  return localise(
    isDecemberWaste
      ? 'prns:errors:insufficientDecemberBalance'
      : 'prns:errors:insufficientNonDecemberBalance'
  )
}

/**
 * @import { Boom } from '@hapi/boom'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 */
