import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { availableForPool } from '#server/common/helpers/waste-balance/available-for-pool.js'
import { isDecemberWasteDeclarationWindowOpen } from '../december-waste-declaration-window.js'
import { fetchDecemberPrnEligibility } from './fetch-december-prn-eligibility.js'
import {
  DECEMBER_WASTE_CONTROL,
  showsDecemberPool
} from './december-waste-control.js'

/**
 * @typedef {{ mode: DecemberPrnEligibility['mode'], isDeclarationWindowOpen: boolean }} DecemberWasteChoice
 */

/**
 * The accreditation's mode and whether December waste can be declared today.
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 * @returns {Promise<DecemberWasteChoice>}
 */
export const readDecemberWasteChoice = async (keys, backendToken) => {
  const [{ mode }, isDeclarationWindowOpen] = await Promise.all([
    fetchDecemberPrnEligibility(keys, backendToken),
    isDecemberWasteDeclarationWindowOpen(keys, backendToken)
  ])

  return { mode, isDeclarationWindowOpen }
}

/**
 * @typedef {(
 *   { mode: 'pool', legend: string, items: Array<{value: string, text: string}>, insetText: string }
 *   | { mode: 'manual', legend: string, items: Array<{value: string, text: string}> }
 *   | { mode: 'none' }
 * )} DecemberWasteControl
 */

/**
 * The December Waste control the create page shows, composed from the
 * accreditation's mode (see fetch-december-prn-eligibility.js), whether its
 * December waste declaration window is open, and the balance the backend
 * reports. `mode` is already exactly one of `pool`, `manual` or `none` on the
 * wire, so this only adds the window gate and, for `pool`, the balance figures.
 * @param {DecemberWasteChoice} choice
 * @param {(key: string, params?: object) => string} localise
 * @param {string} noteTypePlural - 'PRNs' or 'PERNs', for the pool-mode inset text
 * @param {WasteBalance | null} [wasteBalance]
 * @returns {DecemberWasteControl}
 */
export function resolveDecemberWasteControl(
  { mode, isDeclarationWindowOpen },
  localise,
  noteTypePlural,
  wasteBalance
) {
  if (
    showsDecemberPool({
      hasDecemberPool: mode === DECEMBER_WASTE_CONTROL.selectPool,
      isDeclarationWindowOpen
    })
  ) {
    const balance = wasteBalance ?? { amount: 0, availableAmount: 0 }
    const decemberAvailable = availableForPool(balance, true)
    const generalAvailable = availableForPool(balance, false)

    return {
      mode: DECEMBER_WASTE_CONTROL.selectPool,
      legend: localise('prns:create:selectBalanceLegend'),
      items: [
        {
          value: 'true',
          text: localise('prns:create:decemberBalanceOption', {
            balance: formatTonnage(decemberAvailable)
          })
        },
        {
          value: 'false',
          text: localise('prns:create:nonDecemberBalanceOption', {
            balance: formatTonnage(generalAvailable)
          })
        }
      ],
      insetText: localise('prns:create:wasteBalanceEitherText', {
        noteTypePlural
      })
    }
  }

  if (
    mode === DECEMBER_WASTE_CONTROL.declareManually &&
    isDeclarationWindowOpen
  ) {
    return {
      mode: DECEMBER_WASTE_CONTROL.declareManually,
      legend: localise('prns:create:decemberWasteLegend'),
      items: [
        { value: 'false', text: localise('prns:decemberWasteNo') },
        { value: 'true', text: localise('prns:decemberWasteYes') }
      ]
    }
  }

  return { mode: DECEMBER_WASTE_CONTROL.none }
}

/**
 * @import { DecemberPrnEligibility } from './fetch-december-prn-eligibility.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */
