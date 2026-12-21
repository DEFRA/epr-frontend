import Joi from 'joi'

import { errorCodes } from '#server/common/enums/error-codes.js'
import { badRequest } from '#server/common/helpers/logging/cdp-boom.js'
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
  EXCEEDED_BALANCE,
  INSUFFICIENT_BALANCE_ERROR,
  insufficientBalanceError
} from './helpers/insufficient-balance-error.js'
import { buildCreatePrnViewData } from './view-data.js'

/**
 * Where `discardDraftOverBalance` in view-controller.js, the only writer of
 * the redirect, sends a draft the backend refused at confirm: `pool` is
 * `'december'` when the draft drew its December pool, and `exceededBalance`
 * relays the backend's refusal.
 */
const createPageQuery = Joi.object({
  error: Joi.valid(INSUFFICIENT_BALANCE_ERROR),
  pool: Joi.valid('december'),
  exceededBalance: Joi.valid(...Object.values(EXCEEDED_BALANCE)).when('error', {
    is: Joi.exist(),
    then: Joi.required()
  })
}).unknown()

/**
 * @typedef {{ error?: undefined }
 *   | { error: typeof INSUFFICIENT_BALANCE_ERROR, pool?: 'december', exceededBalance: ExceededBalance }} CreatePageQuery
 */

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const controller = {
  options: {
    validate: {
      query: createPageQuery,
      failAction: () => {
        throw badRequest(
          'Create PRN query invalid',
          errorCodes.prnCreateQueryInvalid,
          {
            event: {
              action: 'prn_create_query_invalid',
              reason: 'query not written by the insufficient balance redirect'
            }
          }
        )
      }
    }
  },
  /**
   * @param {HapiRequest & { params: PrnListParams, query: CreatePageQuery }} request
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

    const { query } = request

    if (query.error === INSUFFICIENT_BALANCE_ERROR) {
      const { errors, errorSummary } = insufficientBalanceError(request.t, {
        decemberWasteControlMode: decemberWasteControl.mode,
        isDecemberWaste: query.pool === 'december',
        exceededBalance: query.exceededBalance,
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
 * @import { ExceededBalance } from './helpers/insufficient-balance-error.js'
 */
