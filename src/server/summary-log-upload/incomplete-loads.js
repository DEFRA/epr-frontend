import Boom from '@hapi/boom'
import Joi from 'joi'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { backend, strictly } from '#server/common/helpers/backend-client.js'
import {
  accreditationPath,
  registrationPath as toRegistrationPath
} from '#server/reports/helpers/report-paths.js'

const JSON_API_MEDIA_TYPE = 'application/vnd.api+json'

/**
 * The frontend and the backend address a year's incomplete loads alike: the
 * year sits in the accreditation slot for an accredited stream, and follows
 * the resource for a registered-only one.
 * @param {{ keys: RegistrationKeys, year: Year, accredited: boolean }} stream
 * @returns {string}
 */
const incompleteLoadsPath = ({ keys, year, accredited }) =>
  accredited
    ? `${accreditationPath({ ...keys, year })}/incomplete-loads`
    : `${toRegistrationPath(keys)}/incomplete-loads/${year}`

/**
 * @param {{ keys: RegistrationKeys, year: Year, accredited: boolean }} stream
 * @returns {string}
 */
export const incompleteLoadsDownloadPath = (stream) =>
  `${incompleteLoadsPath(stream)}/records.csv`

const checkSchema = Joi.object({
  data: Joi.object({
    attributes: Joi.object({
      hasIncompleteLoads: Joi.boolean().required()
    })
      .unknown()
      .required()
  })
    .unknown()
    .required()
}).unknown()

/**
 * Whether a stream's latest submitted summary log has loads still incomplete.
 * The answer only decides whether the upload page offers the download, so a
 * failed check hides it rather than failing the page.
 * @param {{
 *   keys: RegistrationKeys,
 *   year: Year,
 *   accredited: boolean,
 *   backendToken: BackendToken,
 *   logger: HapiRequest['logger']
 * }} params
 * @returns {Promise<boolean>}
 */
export const hasIncompleteLoads = async ({
  keys,
  year,
  accredited,
  backendToken,
  logger
}) => {
  try {
    const { data } = await backend(backendToken).get(
      incompleteLoadsPath({ keys, year, accredited }),
      { accept: JSON_API_MEDIA_TYPE, parse: strictly(checkSchema) }
    )

    return data.attributes.hasIncompleteLoads
  } catch (err) {
    if (!(Boom.isBoom(err) && err.output.statusCode === statusCodes.notFound)) {
      logger.error({
        message: 'Failed to check for incomplete loads',
        err,
        event: {
          category: 'upload',
          action: 'check-incomplete-loads-failed',
          reference: `organisationNumber=${keys.organisationNumber}, registrationNumber=${keys.registrationNumber}, year=${year}`
        }
      })
    }

    return false
  }
}

/**
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */
