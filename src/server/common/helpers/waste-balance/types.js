/**
 * `decemberAmount`/`decemberAvailableAmount` are the December portions of
 * `amount`/`availableAmount`, additive and absent until a December portion
 * exists (see epr-backend's ledger-schema.js). `nonDecemberAvailableAmount`
 * is the backend-derived remainder (`availableAmount - decemberAvailableAmount`),
 * present under the same condition as `decemberAvailableAmount`, as is
 * `decemberPartTonne`, the part of the December available balance below a
 * whole tonne, which no PRN can draw on its own.
 * @typedef {{
 *   amount: number
 *   availableAmount: number
 *   decemberAmount?: number
 *   decemberAvailableAmount?: number
 *   decemberPartTonne?: number
 *   nonDecemberAvailableAmount?: number
 * }} WasteBalance
 */

/**
 * @typedef {Record<string, WasteBalance>} WasteBalanceMap
 */

export {} // NOSONAR: javascript:S7787 - Required to make this file a module for JSDoc @import
