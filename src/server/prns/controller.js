import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { mapToSelectOptions } from '#server/common/helpers/waste-organisations/map-to-select-options.js'
import { fetchDecemberPrnEligibility } from './helpers/fetch-december-prn-eligibility.js'
import { toAccreditationKeys } from './helpers/fetch-prn-context.js'
import { fetchPrnWasteBalance } from './helpers/fetch-prn-waste-balance.js'
import { prnsPath } from './helpers/prn-resource.js'
import { resolveDecemberWasteControl } from './helpers/resolve-december-waste-choice.js'
import {
  insufficientBalanceMessage,
  toExceededBalance
} from './helpers/insufficient-balance-error.js'
import { buildCreatePrnViewData } from './view-data.js'

/**
 * Build error data for insufficient balance redirect. `pool` and
 * `exceededBalance` come from discardDraftOverBalance in view-controller.js,
 * the only writer of the redirect: `pool` is `'december'` when the discarded
 * draft drew its December pool, and `exceededBalance` relays the backend's
 * refusal.
 * @param {(key: string, params?: object) => string} localise
 * @param {{
 *   decemberWasteControlMode: string,
 *   pool?: string,
 *   exceededBalance?: ExceededBalance,
 *   noteType: string,
 *   wasteBalance: WasteBalance | null
 * }} redirect
 * @returns {{errors: object, errorSummary: {title: string, list: Array}}}
 */
function buildInsufficientBalanceError(
  localise,
  { decemberWasteControlMode, pool, exceededBalance, noteType, wasteBalance }
) {
  const message = insufficientBalanceMessage(localise, {
    decemberWasteControlMode,
    isDecemberWaste: pool === 'december',
    exceededBalance,
    noteType,
    wasteBalance
  })
  return {
    errors: {},
    errorSummary: {
      title: localise('prns:errorSummaryTitle'),
      list: [{ text: message, href: '#tonnage' }]
    }
  }
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const controller = {
  /**
   * @param {HapiRequest & { params: PrnListParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const keys = toAccreditationKeys(request.params)
    const { backendToken } = request.auth.credentials

    const { registration, accreditation } = await fetchRequiredAccreditation(
      keys,
      backendToken
    )

    const [{ organisations }, wasteBalance, decemberPrnEligibility] =
      await Promise.all([
        request.wasteOrganisationsService.getOrganisations(keys.year),
        fetchPrnWasteBalance({
          keys,
          accreditationNumber: accreditation.accreditationNumber,
          backendToken,
          logger: request.logger
        }),
        fetchDecemberPrnEligibility(keys, backendToken)
      ])

    const { noteType, noteTypePlural } = getNoteTypeDisplayNames(registration)
    const decemberWasteControl = resolveDecemberWasteControl(
      decemberPrnEligibility,
      request.t,
      noteTypePlural,
      wasteBalance
    )

    const viewData = buildCreatePrnViewData(request, {
      keys,
      recipients: mapToSelectOptions(organisations),
      registration,
      wasteBalance,
      decemberWasteControl
    })

    await metrics.journey.start(request, JOURNEY.createPrn, prnsPath(keys))

    // Check for insufficient balance error from redirect

    const { t: localise } = request
    const errorParam = request.query.error

    if (errorParam === 'insufficient_balance') {
      const { errors, errorSummary } = buildInsufficientBalanceError(localise, {
        decemberWasteControlMode: decemberWasteControl.mode,
        pool: /** @type {string | undefined} */ (request.query.pool),
        exceededBalance: toExceededBalance(request.query.exceededBalance),
        noteType,
        wasteBalance
      })
      return h.view('prns/create', { ...viewData, errors, errorSummary })
    }

    return h.view('prns/create', viewData)
  }
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnListParams } from './helpers/session-types.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { ExceededBalance } from './helpers/insufficient-balance-error.js'
 */
