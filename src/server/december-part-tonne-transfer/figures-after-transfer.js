import { Decimal } from 'decimal.js'

/**
 * @import { DecemberBalanceBreakdown } from '#server/common/helpers/waste-balance/december-balance.js'
 */

/**
 * @param {DecemberBalanceBreakdown} breakdown
 * @param {number} tonnage
 * @returns {DecemberBalanceBreakdown}
 */
export const figuresAfterTransfer = (
  { december, nonDecember, total },
  tonnage
) => ({
  december: new Decimal(december).minus(tonnage).toNumber(),
  nonDecember: new Decimal(nonDecember).plus(tonnage).toNumber(),
  total
})
