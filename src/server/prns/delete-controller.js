import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import {
  badImplementation,
  classifierTail
} from '#server/common/helpers/logging/cdp-boom.js'
import {
  fetchPrnContext,
  fetchPrnForUpdate
} from './helpers/fetch-prn-context.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  isIssuingWindowClosedRefusal,
  issuingWindowClosedPage
} from './helpers/issuing-window-closed.js'
import { updatePrnStatus } from './helpers/update-prn-status.js'
import { prnStatuses } from '#server/common/constants/statuses.js'

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const deleteGetController = {
  /**
   * @param {HapiRequest & { params: PrnDetailParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { registration, prn, basePath, prnId } =
      await fetchPrnContext(request)
    const { t: localise } = request

    if (prn.status !== prnStatuses.awaitingAuthorisation) {
      return h.redirect(basePath)
    }

    const { noteType } = getNoteTypeDisplayNames(registration)

    await metrics.journey.start(request, JOURNEY.deletePrn, prnId)

    return h.view('prns/delete', {
      pageTitle: localise('prns:delete:pageTitle', { noteType }),
      heading: localise('prns:delete:heading', { noteType }),
      warningText: localise('prns:delete:warningText', { noteType }),
      confirmButton: localise('prns:delete:confirmButton', { noteType }),
      backUrl: `${basePath}/${prnId}`
    })
  }
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const deletePostController = {
  /**
   * @param {HapiRequest & { params: PrnDetailParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { keys, prnId, prn, basePath, backendToken } =
      await fetchPrnForUpdate(request)

    if (prn.status !== prnStatuses.awaitingAuthorisation) {
      return h.redirect(basePath)
    }

    try {
      await updatePrnStatus(keys, prnId, { status: 'deleted' }, backendToken)

      await metrics.journey.end(request, JOURNEY.deletePrn, prnId)

      return h.redirect(basePath)
    } catch (error) {
      if (isIssuingWindowClosedRefusal(error)) {
        return issuingWindowClosedPage(request, h)
      }

      if (error.isBoom) {
        throw error
      }

      throw badImplementation(
        'Failed to delete PRN',
        errorCodes.prnDeleteFailed,
        {
          event: {
            action: 'delete_prn',
            reason: classifierTail(error)
          }
        }
      )
    }
  }
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnDetailParams } from './helpers/session-types.js'
 */
