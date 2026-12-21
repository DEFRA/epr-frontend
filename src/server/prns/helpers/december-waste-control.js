/**
 * Which December Waste control the create page renders. Exactly one applies to
 * any accreditation: it either accrues a December pool to choose from, or
 * self-declares the marker for disclosure, or neither.
 */
export const DECEMBER_WASTE_CONTROL = Object.freeze({
  selectPool: 'pool',
  declareManually: 'manual',
  none: 'none'
})

/**
 * @typedef {{ hasDecemberPool: boolean, isDeclarationWindowOpen: boolean }} DecemberPool
 */

/**
 * The pool-selection state, shared by the create page's balance selector (see
 * resolve-december-waste-choice.js) and the available balance panel (see
 * waste-balance/waste-balance-panel.js): the accreditation accrues a December
 * pool and December waste can be declared today.
 * @param {DecemberPool} decemberPool
 * @returns {boolean}
 */
export const showsDecemberPool = ({
  hasDecemberPool,
  isDeclarationWindowOpen
}) => hasDecemberPool && isDeclarationWindowOpen
