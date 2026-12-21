import { statusCodes } from '#server/common/constants/status-codes.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  isIssuingWindowClosedRefusal,
  issuingWindowClosedPage
} from './helpers/issuing-window-closed.js'
import { toAccreditationKeys } from './helpers/fetch-prn-context.js'
import { prnsPath } from './helpers/prn-resource.js'
import { updatePrnStatus } from './helpers/update-prn-status.js'
import { homePath } from '#server/organisations/home-page.js'
import { prnStatuses } from '#server/common/constants/statuses.js'

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const issueController = {
  /**
   * @param {HapiRequest & { params: PrnDetailParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const keys = toAccreditationKeys(request.params)
    const { prnId } = request.params
    const session = request.auth.credentials
    const notePath = `${prnsPath(keys)}/${prnId}`

    try {
      const updatedPrn = await updatePrnStatus(
        keys,
        prnId,
        { status: prnStatuses.awaitingAcceptance },
        session.backendToken
      )

      // Store prnNumber in session to mitigate MongoDB replication lag.
      // The issued page fetches the PRN fresh, but the write may not have
      // replicated yet, so the session value takes priority.
      request.yar.set('prnIssued', {
        id: prnId,
        prnNumber: updatedPrn.prnNumber
      })

      await metrics.journey.end(request, JOURNEY.issuePrn, prnId)

      return h.redirect(`${notePath}/issued`)
    } catch (error) {
      if (isIssuingWindowClosedRefusal(error)) {
        return issuingWindowClosedPage(request, h)
      }

      request.logger.error({ message: 'Failed to issue PRN', err: error })

      if (error.isBoom && error.output.statusCode === statusCodes.conflict) {
        return h.redirect(
          `${homePath(keys.organisationNumber, { year: keys.year })}/error`
        )
      }

      // All other errors (including WB calculation failures) redirect to action page
      return h.redirect(`${notePath}?error=issue_failed`)
    }
  }
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnDetailParams } from './helpers/session-types.js'
 */
