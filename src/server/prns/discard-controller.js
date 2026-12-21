import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import {
  badImplementation,
  classifierTail
} from '#server/common/helpers/logging/cdp-boom.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { toAccreditationKeys } from './helpers/fetch-prn-context.js'
import { prnsPath } from './helpers/prn-resource.js'
import {
  isIssuingWindowClosedRefusal,
  issuingWindowClosedPage
} from './helpers/issuing-window-closed.js'
import { updatePrnStatus } from './helpers/update-prn-status.js'
import { prnStatuses } from '#server/common/constants/statuses.js'

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const discardGetController = {
  /**
   * @param {HapiRequest & { params: PrnDetailParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const keys = toAccreditationKeys(request.params)
    const { prnId } = request.params
    const { t: localise } = request

    /** @type {PrnDraftSession | null} */
    const prnDraft = request.yar.get('prnDraft')

    if (prnDraft?.id !== prnId) {
      return h.redirect(`${prnsPath(keys)}/create`)
    }

    const { registration } = await fetchRequiredAccreditation(
      keys,
      request.auth.credentials.backendToken
    )

    const { noteType } = getNoteTypeDisplayNames(registration)

    const viewUrl = `${prnsPath(keys)}/${prnId}/view`

    await metrics.journey.start(request, JOURNEY.discardPrn, prnId)

    return h.view('prns/discard', {
      pageTitle: localise('prns:discard:pageTitle', { noteType }),
      heading: localise('prns:discard:heading', { noteType }),
      warningText: localise('prns:discard:warningText', { noteType }),
      confirmButton: localise('prns:discard:confirmButton'),
      backUrl: viewUrl
    })
  }
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const discardPostController = {
  /**
   * @param {HapiRequest & { params: PrnDetailParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const keys = toAccreditationKeys(request.params)
    const { prnId } = request.params
    const session = request.auth.credentials

    const createUrl = `${prnsPath(keys)}/create`

    /** @type {PrnDraftSession | null} */
    const prnDraft = request.yar.get('prnDraft')

    if (prnDraft?.id !== prnId) {
      return h.redirect(createUrl)
    }

    try {
      await updatePrnStatus(
        keys,
        prnId,
        { status: prnStatuses.discarded },
        session.backendToken
      )

      request.yar.clear('prnDraft')

      await metrics.journey.end(request, JOURNEY.discardPrn, prnId)

      return h.redirect(createUrl)
    } catch (error) {
      if (isIssuingWindowClosedRefusal(error)) {
        return issuingWindowClosedPage(request, h)
      }

      if (error.isBoom) {
        throw error
      }

      throw badImplementation(
        'Failed to discard PRN',
        errorCodes.prnDiscardFailed,
        {
          event: {
            action: 'discard_prn',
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
 * @import { PrnDetailParams, PrnDraftSession } from './helpers/session-types.js'
 */
