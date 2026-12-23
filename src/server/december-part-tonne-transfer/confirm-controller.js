import Joi from 'joi'

import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import { badRequest } from '#server/common/helpers/logging/cdp-boom.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'

import { figuresAfterTransfer } from './figures-after-transfer.js'
import { notCompletedPath, transferredPath } from './paths.js'
import { readDecemberPartTonne } from './read-december-part-tonne.js'
import { keepTransferResult } from './session.js'
import {
  TRANSFER_OUTCOME,
  transferDecemberPartTonne
} from './transfer-december-part-tonne.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 * @import { DecemberPartTonne } from './read-december-part-tonne.js'
 */

const ANSWER = Object.freeze(/** @type {const} */ ({ YES: 'yes', NO: 'no' }))

/** @typedef {(typeof ANSWER)[keyof typeof ANSWER]} Answer */

/**
 * `tonnage` and `version` are what the page showed, sent back so the backend
 * transfers only the figures the operator confirmed.
 * @typedef {{ answer?: Answer, tonnage: number, version: string }} ConfirmPayload
 */

const confirmPayload = Joi.object({
  crumb: Joi.string(),
  answer: Joi.string().valid(...Object.values(ANSWER)),
  tonnage: Joi.number().positive().required(),
  version: Joi.string().required()
})

/** @typedef {HapiRequest & { params: AccreditationKeys }} ConfirmRequest */

/**
 * @param {ConfirmRequest} request
 * @returns {AccreditationKeys}
 */
const keysOf = ({
  params: { organisationNumber, registrationNumber, year }
}) => ({
  organisationNumber,
  registrationNumber,
  year
})

/**
 * @param {ConfirmRequest} request
 * @param {ResponseToolkit} h
 */
const toHomepage = (request, h) =>
  h.redirect(request.localiseUrl(accreditationPath(keysOf(request))))

/**
 * @param {ConfirmRequest} request
 * @param {DecemberPartTonne} partTonne
 * @param {{ unanswered: boolean }} state
 */
const confirmPage = (
  request,
  { breakdown, tonnage, version },
  { unanswered }
) => {
  const { t: localise } = request
  const homepage = request.localiseUrl(accreditationPath(keysOf(request)))
  const after = figuresAfterTransfer(breakdown, tonnage)
  const shownTonnage = formatTonnage(tonnage)
  const chooseOne = localise('december-part-tonne-transfer:confirm.chooseOne')

  return {
    pageTitle: localise('december-part-tonne-transfer:confirm.pageTitle'),
    heading: localise('december-part-tonne-transfer:confirm.heading'),
    cannotBeUndone: localise(
      'december-part-tonne-transfer:confirm.cannotBeUndone'
    ),
    question: localise('december-part-tonne-transfer:confirm.question', {
      tonnage: shownTonnage
    }),
    ifYouMake: localise('december-part-tonne-transfer:confirm.ifYouMake'),
    figuresAfter: [
      localise('december-part-tonne-transfer:confirm.decemberWillBe', {
        tonnage: formatTonnage(after.december)
      }),
      localise('december-part-tonne-transfer:confirm.nonDecemberWillBe', {
        tonnage: formatTonnage(after.nonDecember)
      }),
      localise('december-part-tonne-transfer:confirm.totalStill', {
        tonnage: formatTonnage(after.total)
      })
    ],
    answers: [
      {
        value: ANSWER.YES,
        text: localise('december-part-tonne-transfer:confirm.yes', {
          tonnage: shownTonnage
        })
      },
      {
        value: ANSWER.NO,
        text: localise('december-part-tonne-transfer:confirm.no')
      }
    ],
    continueText: localise('december-part-tonne-transfer:confirm.continue'),
    cancel: {
      text: localise('december-part-tonne-transfer:confirm.cancel'),
      href: homepage
    },
    backUrl: homepage,
    tonnage: String(tonnage),
    version,
    ...(unanswered && {
      errorSummary: {
        titleText: localise(
          'december-part-tonne-transfer:confirm.errorSummaryTitle'
        ),
        errorList: [{ text: chooseOne, href: '#answer' }]
      },
      errorMessage: { text: chooseOne }
    })
  }
}

/**
 * The confirmation page, or the homepage where there is nothing to transfer.
 * @param {ConfirmRequest} request
 * @param {ResponseToolkit} h
 * @param {{ unanswered: boolean }} state
 */
const showConfirmation = async (request, h, state) => {
  const partTonne = await readDecemberPartTonne({
    keys: keysOf(request),
    backendToken: request.auth.credentials.backendToken,
    logger: request.logger
  })

  return partTonne
    ? h.view(
        'december-part-tonne-transfer/confirm',
        confirmPage(request, partTonne, state)
      )
    : toHomepage(request, h)
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const confirmGetController = {
  /**
   * @param {ConfirmRequest} request
   * @param {ResponseToolkit} h
   */
  handler: (request, h) => showConfirmation(request, h, { unanswered: false })
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const confirmPostController = {
  options: {
    validate: {
      payload: confirmPayload,
      failAction: () => {
        throw badRequest(
          'December part-tonne transfer form invalid',
          errorCodes.decemberPartTonneTransferInvalid,
          {
            event: {
              action: 'december_part_tonne_transfer_invalid',
              reason: 'form not written by the confirmation page'
            }
          }
        )
      }
    }
  },
  /**
   * @param {ConfirmRequest & { payload: ConfirmPayload }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { answer, tonnage, version } = request.payload

    if (answer === undefined) {
      return showConfirmation(request, h, { unanswered: true })
    }

    if (answer === ANSWER.NO) {
      return toHomepage(request, h)
    }

    const keys = keysOf(request)
    const homepage = accreditationPath(keys)
    const outcome = await transferDecemberPartTonne({
      keys,
      tonnage,
      version,
      backendToken: request.auth.credentials.backendToken
    })

    if (outcome === TRANSFER_OUTCOME.TRANSFERRED) {
      keepTransferResult(request, { outcome: 'transferred', homepage })
      return h.redirect(request.localiseUrl(transferredPath(keys)))
    }

    if (outcome === TRANSFER_OUTCOME.BALANCE_MOVED_ON) {
      keepTransferResult(request, {
        outcome: 'not-completed',
        homepage,
        tonnage
      })
      return h.redirect(request.localiseUrl(notCompletedPath(keys)))
    }

    return toHomepage(request, h)
  }
}
