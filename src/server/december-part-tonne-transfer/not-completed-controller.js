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
 * @typedef {typeof TRANSFER_OUTCOME.BALANCE_MOVED_ON | typeof TRANSFER_OUTCOME.NOT_ALLOWED} NotCompletedOutcome
 */

/**
 * What the page says for each reason the backend refused the transfer.
 * @type {Readonly<Record<NotCompletedOutcome, readonly string[]>>}
 */
const PARAGRAPH_KEYS_OF = Object.freeze({
  [TRANSFER_OUTCOME.BALANCE_MOVED_ON]: [
    'december-part-tonne-transfer:notCompleted.changed',
    'december-part-tonne-transfer:notCompleted.returnToDecide'
  ],
  [TRANSFER_OUTCOME.NOT_ALLOWED]: [
    'december-part-tonne-transfer:notCompleted.notAllowed'
  ]
})

/** @type {readonly NotCompletedOutcome[]} */
const NOT_COMPLETED_OUTCOMES = [
  TRANSFER_OUTCOME.BALANCE_MOVED_ON,
  TRANSFER_OUTCOME.NOT_ALLOWED
]

/**
 * Why the transfer the operator confirmed was not made: the balance moved on
 * after they saw it, or the accreditation or window no longer allows it.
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
      outcomes: NOT_COMPLETED_OUTCOMES,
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
      paragraphs: PARAGRAPH_KEYS_OF[result.outcome].map((key) =>
        localise(key, { tonnage: formatTonnage(result.tonnage) })
      ),
      returnToDashboard: {
        text: localise('december-part-tonne-transfer:returnToDashboard'),
        href: dashboard
      },
      backUrl: dashboard
    })
  }
}
