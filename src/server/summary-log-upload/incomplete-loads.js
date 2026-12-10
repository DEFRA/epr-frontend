import Joi from 'joi'

import { config } from '#config/config.js'
import { backend, strictly } from '#server/common/helpers/backend-client.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

const JSON_API_MEDIA_TYPE = 'application/vnd.api+json'

const AVAILABLE = 'available'

/** @type {Joi.ObjectSchema<{ data: { attributes: { status: string } } }>} */
const checkSchema = Joi.object({
  data: Joi.object({
    attributes: Joi.object({ status: Joi.string().required() })
      .unknown()
      .required()
  })
    .unknown()
    .required()
}).unknown()

/**
 * The backend's address for a stream's incomplete loads, which the frontend
 * mirrors.
 * @param {IncompleteLoadsStream} stream
 */
const incompleteLoadsPath = ({ keys, year, accredited }) =>
  accredited
    ? `${registrationPath(keys)}/accreditations/${year}/incomplete-loads`
    : `${registrationPath(keys)}/incomplete-loads/${year}`

/**
 * @param {IncompleteLoadsStream} stream
 */
export const incompleteLoadsRecordsPath = (stream) =>
  `${incompleteLoadsPath(stream)}/records.csv`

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
        accept: JSON_API_MEDIA_TYPE,
        timeout: config.get('incompleteLoadsCheckTimeout'),
        parse: strictly(checkSchema)
      }
    )

    return data.attributes.status === AVAILABLE
      ? incompleteLoadsRecordsPath(stream)
      : undefined
  } catch (err) {
    const { keys, year, accredited } = stream

    request.logger.error({
      message: 'Failed to check for incomplete loads',
      err,
      event: {
        category: 'upload',
        action: 'incomplete-loads-check-failed',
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
