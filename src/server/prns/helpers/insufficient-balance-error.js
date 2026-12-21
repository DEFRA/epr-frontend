import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { DECEMBER_WASTE_CONTROL } from './december-waste-control.js'

/**
 * Contract with the backend: a raise it refuses for want of balance answers
 * 409 with this `code`, and says in `exceededBalance` which balance the
 * tonnage went over.
 */
const INSUFFICIENT_BALANCE_CODE = 'INSUFFICIENT_AVAILABLE_BALANCE'

/** The create page's `error` query value after a raise refused at confirm. */
export const INSUFFICIENT_BALANCE_ERROR = 'insufficient_balance'

export const EXCEEDED_BALANCE = Object.freeze(
  /** @type {const} */ ({ pool: 'pool', combined: 'combined' })
)

/** @typedef {(typeof EXCEEDED_BALANCE)[keyof typeof EXCEEDED_BALANCE]} ExceededBalance */

/**
 * @typedef {Boom & {
 *   output: { payload: { code: string, exceededBalance: ExceededBalance } }
 * }} InsufficientBalanceRefusal
 */

/**
 * @param {Error & { output?: { payload: Payload & { code?: unknown } } }} error
 * @returns {error is InsufficientBalanceRefusal}
 */
export const isInsufficientBalanceRefusal = (error) =>
  error.output?.payload?.code === INSUFFICIENT_BALANCE_CODE

/**
 * The tonnage error for a refused raise. In pool mode the operator chose a
 * pot themselves, so the message names that pot, or the total when the
 * combined balance was the lower; otherwise the page shows one balance and
 * the general message fits. When the balance can't be read, the total
 * message leaves out the figure.
 * @param {(key: string, params?: object) => string} localise
 * @param {{
 *   decemberWasteControlMode: string,
 *   isDecemberWaste?: boolean,
 *   exceededBalance: ExceededBalance,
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
    return wasteBalance
      ? localise('prns:errors:insufficientTotalBalance', {
          noteType,
          balance: formatTonnage(wasteBalance.availableAmount)
        })
      : localise('prns:errors:insufficientTotalBalanceWithoutFigure', {
          noteType
        })
  }

  return localise(
    isDecemberWaste
      ? 'prns:errors:insufficientDecemberBalance'
      : 'prns:errors:insufficientNonDecemberBalance'
  )
}

/**
 * The create page's tonnage error for a refused raise, inline on the field and
 * in the error summary.
 * @param {(key: string, params?: object) => string} localise
 * @param {Parameters<typeof insufficientBalanceMessage>[1]} refusal
 * @returns {{
 *   errors: { tonnage: { text: string } },
 *   errorSummary: { title: string, list: Array<{ text: string, href: string }> }
 * }}
 */
export const insufficientBalanceError = (localise, refusal) => {
  const message = insufficientBalanceMessage(localise, refusal)
  return {
    errors: { tonnage: { text: message } },
    errorSummary: {
      title: localise('prns:errorSummaryTitle'),
      list: [{ text: message, href: '#tonnage' }]
    }
  }
}

/**
 * @import { Boom, Payload } from '@hapi/boom'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 */
