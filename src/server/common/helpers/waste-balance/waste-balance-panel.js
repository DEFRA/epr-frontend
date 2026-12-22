import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { showsDecemberPool } from '#server/prns/helpers/december-waste-control.js'
import { toDecemberBalanceBreakdown } from './december-balance.js'

/**
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { DecemberPool } from '#server/prns/helpers/december-waste-control.js'
 * @import { WasteBalance } from './types.js'
 */

/**
 * `testId` names the figure for the journey tests.
 * @typedef {{ label: string, amount: string, testId: string }} WasteBalanceRow
 */

/**
 * The balance panel on the accreditation homepage and the PRN list: one
 * figure, or a figure per row.
 * @typedef {(
 *   { kind: 'available', title: string, amount: string, hint: string }
 *   | { kind: 'breakdown', title: string, rows: WasteBalanceRow[], hint: string }
 * )} WasteBalancePanel
 */

/**
 * @typedef {{
 *   wasteBalance: Partial<WasteBalance> | null | undefined,
 *   decemberPool: DecemberPool,
 *   issuingWindowClosed: boolean,
 *   noteTypePlural: 'PRNs' | 'PERNs',
 *   year: Year,
 *   localise: (key: string, params?: object) => string
 * }} WasteBalancePanelFacts
 */

/**
 * @param {WasteBalancePanelFacts['localise']} localise
 * @param {{ december: number, nonDecember: number, total: number } | null} breakdown
 * @param {number} total
 * @param {(tonnage: number) => string} amountOf
 * @returns {WasteBalanceRow[]}
 */
const rowsOf = (localise, breakdown, total, amountOf) => {
  const totalRow = {
    label: localise('common:wasteBalance.decemberPanel.total'),
    amount: amountOf(breakdown?.total ?? total),
    testId: 'total-waste-balance'
  }

  return breakdown
    ? [
        {
          label: localise('common:wasteBalance.decemberPanel.december'),
          amount: amountOf(breakdown.december),
          testId: 'december-waste-balance'
        },
        {
          label: localise('common:wasteBalance.decemberPanel.nonDecember'),
          amount: amountOf(breakdown.nonDecember),
          testId: 'non-december-waste-balance'
        },
        totalRow
      ]
    : [totalRow]
}

/**
 * Once the year's issuing window has closed the balance can no longer be used,
 * so every figure is shown as unused, split where the accreditation has a
 * December pool. While it is open, the balance splits only while December
 * waste can be declared.
 * @param {WasteBalancePanelFacts} facts
 * @returns {WasteBalancePanel}
 */
export const toWasteBalancePanel = ({
  wasteBalance,
  decemberPool,
  issuingWindowClosed,
  noteTypePlural,
  year,
  localise
}) => {
  const total = wasteBalance?.availableAmount ?? 0

  if (issuingWindowClosed) {
    return {
      kind: 'breakdown',
      title: localise('common:wasteBalance.unused.title', { year }),
      rows: rowsOf(
        localise,
        toDecemberBalanceBreakdown({
          showsDecember: decemberPool.hasDecemberPool,
          wasteBalance
        }),
        total,
        (tonnage) =>
          localise('common:wasteBalance.unused.amount', {
            tonnage: formatTonnage(tonnage)
          })
      ),
      hint: localise('common:wasteBalance.unused.hint', { noteTypePlural })
    }
  }

  if (showsDecemberPool(decemberPool)) {
    return {
      kind: 'breakdown',
      title: localise('common:wasteBalance.decemberPanel.title'),
      rows: rowsOf(
        localise,
        toDecemberBalanceBreakdown({ showsDecember: true, wasteBalance }),
        total,
        formatTonnage
      ),
      hint: localise('common:wasteBalance.decemberPanel.hint', {
        noteTypePlural
      })
    }
  }

  return {
    kind: 'available',
    title: localise('common:wasteBalance.available.title'),
    amount: localise('common:wasteBalance.available.amount', {
      tonnage: formatTonnage(total)
    }),
    hint: localise('common:wasteBalance.available.hint', { noteTypePlural })
  }
}
