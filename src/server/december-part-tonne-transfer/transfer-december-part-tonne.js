import { backend, MEDIA_TYPES } from '#server/common/helpers/backend-client.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'

/**
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */

export const TRANSFER_OUTCOME = Object.freeze(
  /** @type {const} */ ({
    TRANSFERRED: 'transferred',
    BALANCE_MOVED_ON: 'balance-moved-on',
    NOT_ALLOWED: 'not-allowed'
  })
)

/** @typedef {(typeof TRANSFER_OUTCOME)[keyof typeof TRANSFER_OUTCOME]} TransferOutcome */

/**
 * What each refusal epr-backend gives a transfer means to the operator. The
 * first three all mean the figures they confirmed are out of date.
 * @type {Readonly<Record<string, TransferOutcome>>}
 */
const OUTCOME_OF_REFUSAL = Object.freeze({
  'precondition-failed': TRANSFER_OUTCOME.BALANCE_MOVED_ON,
  'waste-balance-changed': TRANSFER_OUTCOME.BALANCE_MOVED_ON,
  'nothing-to-transfer': TRANSFER_OUTCOME.BALANCE_MOVED_ON,
  'accreditation-not-approved': TRANSFER_OUTCOME.NOT_ALLOWED,
  'waste-balance-transfers-closed': TRANSFER_OUTCOME.NOT_ALLOWED
})

const DECEMBER_PART_TONNE_KIND = 'decemberPartTonne'

/**
 * The code of the first JSON:API error the backend refused with, which the
 * backend client keeps on the Boom it throws.
 * @param {unknown} error
 * @returns {string | undefined}
 */
const refusalCodeOf = (error) =>
  /** @type {{ output?: { payload?: { errors?: { code?: string }[] } } }} */ (
    error
  )?.output?.payload?.errors?.[0]?.code

/**
 * Asks the backend to transfer the tonnage the operator confirmed, based on
 * the version of the balance they saw.
 * @param {{
 *   keys: AccreditationKeys,
 *   tonnage: number,
 *   version: string,
 *   backendToken: BackendToken
 * }} params
 * @returns {Promise<TransferOutcome>}
 */
export const transferDecemberPartTonne = async ({
  keys,
  tonnage,
  version,
  backendToken
}) => {
  try {
    await backend(backendToken).post(
      `${accreditationPath(keys)}/waste-balance-transfers`,
      {
        data: {
          type: 'wasteBalanceTransfers',
          attributes: { kind: DECEMBER_PART_TONNE_KIND, tonnage }
        }
      },
      {
        accept: MEDIA_TYPES.jsonApi,
        contentType: MEDIA_TYPES.jsonApi,
        ifMatch: version
      }
    )
    return TRANSFER_OUTCOME.TRANSFERRED
  } catch (error) {
    const outcome = OUTCOME_OF_REFUSAL[refusalCodeOf(error) ?? '']
    if (outcome) {
      return outcome
    }
    throw error
  }
}
