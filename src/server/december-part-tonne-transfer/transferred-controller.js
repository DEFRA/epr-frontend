import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { backend } from '#server/common/helpers/backend-client.js'
import { decemberBalanceBreakdownOf } from '#server/common/helpers/waste-balance/december-balance.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'

import { accreditationKeysOf } from './paths.js'
import { takeTransferResult } from './session.js'
import { TRANSFER_OUTCOME } from './transfer-december-part-tonne.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */

/**
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 * @returns {Promise<WasteBalance>}
 */
const readBalance = (keys, backendToken) =>
  backend(backendToken).get(`${accreditationPath(keys)}/waste-balance`)

/**
 * The balances once the transfer is made, shown once, straight after it.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
export const transferredController = {
  /**
   * @param {HapiRequest & { params: AccreditationKeys }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const keys = accreditationKeysOf(request)
    const homepage = accreditationPath(keys)

    if (
      !takeTransferResult(request, {
        outcomes: [TRANSFER_OUTCOME.TRANSFERRED],
        homepage
      })
    ) {
      return h.redirect(request.localiseUrl(homepage))
    }

    const { t: localise } = request
    const breakdown = decemberBalanceBreakdownOf(
      await readBalance(keys, request.auth.credentials.backendToken)
    )

    return h.view('december-part-tonne-transfer/transferred', {
      pageTitle: localise('december-part-tonne-transfer:transferred.pageTitle'),
      heading: localise('december-part-tonne-transfer:transferred.heading'),
      balances: [
        localise('december-part-tonne-transfer:transferred.december', {
          tonnage: formatTonnage(breakdown.december)
        }),
        localise('december-part-tonne-transfer:transferred.nonDecember', {
          tonnage: formatTonnage(breakdown.nonDecember)
        })
      ],
      returnToDashboard: {
        text: localise('december-part-tonne-transfer:returnToDashboard'),
        href: request.localiseUrl(homepage)
      }
    })
  }
}
