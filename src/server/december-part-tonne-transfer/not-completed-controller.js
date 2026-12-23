import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'

import { accreditationKeysOf } from './paths.js'
import { takeTransferResult } from './session.js'
import { TRANSFER_OUTCOME } from './transfer-december-part-tonne.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */

/**
 * Why the transfer the operator confirmed was not made: the balance moved on
 * after they saw it.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
export const notCompletedController = {
  /**
   * @param {HapiRequest & { params: AccreditationKeys }} request
   * @param {ResponseToolkit} h
   */
  handler(request, h) {
    const homepage = accreditationPath(accreditationKeysOf(request))
    const result = takeTransferResult(request, {
      outcome: TRANSFER_OUTCOME.BALANCE_MOVED_ON,
      homepage
    })

    if (!result) {
      return h.redirect(request.localiseUrl(homepage))
    }

    const { t: localise } = request
    const dashboard = request.localiseUrl(homepage)

    return h.view('december-part-tonne-transfer/not-completed', {
      pageTitle: localise(
        'december-part-tonne-transfer:notCompleted.pageTitle'
      ),
      heading: localise('december-part-tonne-transfer:notCompleted.heading'),
      paragraphs: [
        localise('december-part-tonne-transfer:notCompleted.changed', {
          tonnage: formatTonnage(result.tonnage)
        }),
        localise('december-part-tonne-transfer:notCompleted.returnToDecide')
      ],
      returnToDashboard: {
        text: localise('december-part-tonne-transfer:returnToDashboard'),
        href: dashboard
      },
      backUrl: dashboard
    })
  }
}
