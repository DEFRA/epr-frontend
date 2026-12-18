import Joi from 'joi'

import { config } from '#config/config.js'
import {
  backend,
  MEDIA_TYPES,
  strictly
} from '#server/common/helpers/backend-client.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

const AVAILABLE = 'available'

/** @type {Joi.ObjectSchema<{ data: { type: 'incompleteLoads', attributes: { status: string } } }>} */
const checkSchema = Joi.object({
  data: Joi.object({
    type: Joi.string().valid('incompleteLoads').required(),
    attributes: Joi.object({ status: Joi.string().required() })
      .unknown()
      .required()
  })
    .unknown()
    .required()
}).unknown()

/**
 * Takes the route's placeholders as well as real values, so the routes and the
 * links they serve share one address.
 * @param {string} registration
 * @param {{ accredited: boolean, year: Year | '{year}' }} stream
 */
const incompleteLoadsPathUnder = (registration, { accredited, year }) =>
  accredited
    ? `${registration}/accreditations/${year}/incomplete-loads`
    : `${registration}/incomplete-loads/${year}`

/**
 * @param {string} registration
 * @param {{ accredited: boolean, year: Year | '{year}' }} stream
 */
export const incompleteLoadsRecordsPathUnder = (registration, stream) =>
  `${incompleteLoadsPathUnder(registration, stream)}/records.csv`

/**
 * @param {IncompleteLoadsStream} stream
 */
const incompleteLoadsPath = ({ keys, ...stream }) =>
  incompleteLoadsPathUnder(registrationPath(keys), stream)

/**
 * @param {IncompleteLoadsStream} stream
 */
export const incompleteLoadsRecordsPath = ({ keys, ...stream }) =>
  incompleteLoadsRecordsPathUnder(registrationPath(keys), stream)

/**
 * `AbortSignal.timeout` aborts the request with a `TimeoutError`, which the
 * backend client keeps as the cause of the error it throws.
 * @param {unknown} err
 */
const isTimeout = (err) =>
  /** @type {{ cause?: { name?: string } }} */ (err)?.cause?.name ===
  'TimeoutError'

/**
 * The download's address when the backend has the stream's incomplete loads
 * to list. The check is speculative, so a failure hides the download rather
 * than the upload page.
 * @param {HapiRequest} request
 * @param {IncompleteLoadsStream} stream
 * @returns {Promise<string | undefined>}
 */
export const incompleteLoadsDownloadUrl = async (request, stream) => {
  try {
    const { data } = await backend(request.auth.credentials.backendToken).get(
      incompleteLoadsPath(stream),
      {
        accept: MEDIA_TYPES.jsonApi,
        timeout: config.get('incompleteLoadsCheckTimeout'),
        parse: strictly(checkSchema)
      }
    )

    return data.attributes.status === AVAILABLE
      ? incompleteLoadsRecordsPath(stream)
      : undefined
  } catch (err) {
    const { keys, year, accredited } = stream

    request.logger.warn({
      message: 'Failed to check for incomplete loads',
      err,
      event: {
        category: 'upload',
        action: isTimeout(err)
          ? 'incomplete-loads-check-timed-out'
          : 'incomplete-loads-check-failed',
        reference: `organisationNumber=${keys.organisationNumber}, registrationNumber=${keys.registrationNumber}, year=${year}, accredited=${accredited}`
      }
    })

    return undefined
  }
}

/**
 * @typedef {{ keys: RegistrationKeys, year: Year, accredited: boolean }} IncompleteLoadsStream
 */

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */
