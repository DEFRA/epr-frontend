import { take } from '#server/common/helpers/session-cache/take.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { TRANSFER_OUTCOME } from './transfer-december-part-tonne.js'
 */

/**
 * What became of the operator's transfer, kept for the one page after it.
 * `homepage` is the accreditation it was made on, so the page shows only
 * after a transfer on that accreditation.
 * @typedef {(
 *   { outcome: typeof TRANSFER_OUTCOME.TRANSFERRED, homepage: string }
 *   | {
 *       outcome: typeof TRANSFER_OUTCOME.BALANCE_MOVED_ON | typeof TRANSFER_OUTCOME.NOT_ALLOWED,
 *       homepage: string,
 *       tonnage: number
 *     }
 * )} TransferResult
 */

const SESSION_KEY = 'decemberPartTonneTransfer'

/**
 * @param {HapiRequest} request
 * @param {TransferResult} result
 */
export const keepTransferResult = (request, result) => {
  request.yar.set(SESSION_KEY, result)
}

/**
 * The result kept for this accreditation's homepage, taken so a reload finds
 * none.
 * @template {TransferResult['outcome']} Outcome
 * @param {HapiRequest} request
 * @param {{ outcomes: ReadonlyArray<Outcome>, homepage: string }} expected
 * @returns {Extract<TransferResult, { outcome: Outcome }> | null}
 */
export const takeTransferResult = (request, { outcomes, homepage }) => {
  const result = /** @type {TransferResult | null} */ (
    take(request.yar, SESSION_KEY)
  )

  return result &&
    outcomes.some((outcome) => outcome === result.outcome) &&
    result.homepage === homepage
    ? /** @type {Extract<TransferResult, { outcome: Outcome }>} */ (result)
    : null
}
