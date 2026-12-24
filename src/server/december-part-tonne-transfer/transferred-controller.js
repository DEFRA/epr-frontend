import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { backend } from '#server/common/helpers/backend-client.js'
import { formatDate } from '#server/common/helpers/format-date.js'
import { formatTime, UK_TIME_ZONE } from '#server/common/helpers/format-time.js'
import { decemberBalanceBreakdownOf } from '#server/common/helpers/waste-balance/december-balance.js'
import { findDecemberWasteDeclarationWindow } from '#server/prns/december-waste-declaration-window.js'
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
 * The December waste window the accreditation transfers within, or null where
 * the backend has none.
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 */
const findDecemberWasteWindow = (
  { organisationNumber, registrationNumber, year },
  backendToken
) =>
  findDecemberWasteDeclarationWindow(
    { keys: { organisationNumber, registrationNumber }, year },
    backendToken
  )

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
    const { backendToken } = request.auth.credentials
    const [wasteBalance, decemberWasteWindow] = await Promise.all([
      readBalance(keys, backendToken),
      findDecemberWasteWindow(keys, backendToken)
    ])
    const breakdown = decemberBalanceBreakdownOf(wasteBalance)

    return h.view('december-part-tonne-transfer/transferred', {
      pageTitle: localise('december-part-tonne-transfer:transferred.pageTitle'),
      heading: localise('december-part-tonne-transfer:transferred.heading'),
      balances: [
        localise('december-part-tonne-transfer:transferred.december', {
          tonnage: formatTonnage(breakdown.december)
        }),
        localise('december-part-tonne-transfer:transferred.nonDecember', {
          tonnage: formatTonnage(breakdown.nonDecember)
        }),
        localise('december-part-tonne-transfer:transferred.total', {
          tonnage: formatTonnage(breakdown.total)
        })
      ],
      ...(decemberWasteWindow && {
        transferUntil: localise(
          'december-part-tonne-transfer:transferred.transferUntil',
          {
            time: formatTime(decemberWasteWindow.period.closesAt),
            date: formatDate(decemberWasteWindow.period.closesAt, {
              timeZone: UK_TIME_ZONE
            })
          }
        )
      }),
      returnToDashboard: {
        text: localise('december-part-tonne-transfer:returnToDashboard'),
        href: request.localiseUrl(homepage)
      }
    })
  }
}
