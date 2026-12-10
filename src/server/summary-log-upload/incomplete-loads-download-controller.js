import { errorCodes } from '#server/common/enums/error-codes.js'
import { backend } from '#server/common/helpers/backend-client.js'
import {
  paramsOrNotFound,
  yearParamsSchema
} from '#server/registrations/details/helpers/params-validation.js'
import { incompleteLoadsRecordsPath } from '#server/summary-log-upload/incomplete-loads.js'

const DEFAULT_CONTENT_TYPE = 'text/csv; charset=utf-8'

const yearOrNotFound = paramsOrNotFound(yearParamsSchema, {
  message: 'Incomplete loads not found',
  code: errorCodes.registrationNotFound,
  action: 'download_incomplete_loads',
  reason: 'the address holds no such organisation number or year'
})

/**
 * A stream's incomplete loads as CSV, at the address the backend serves them
 * from. The backend authorises the caller and names the file; the body is
 * passed straight through rather than held.
 * @param {{ accredited: boolean }} options
 * @returns {Partial<HapiServerRoute<HapiRequest>>}
 */
export const incompleteLoadsDownloadController = ({ accredited }) => ({
  options: { validate: yearOrNotFound },
  /**
   * @param {HapiRequest & { params: RegistrationYearKeys }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { year, ...keys } = request.params

    const { body, contentDisposition, contentType } = await backend(
      request.auth.credentials.backendToken
    ).stream(incompleteLoadsRecordsPath({ keys, year, accredited }))

    const response = h.response(body).type(contentType ?? DEFAULT_CONTENT_TYPE)

    return contentDisposition
      ? response.header('Content-Disposition', contentDisposition)
      : response
  }
})

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { RegistrationYearKeys } from '#server/reports/helpers/report-paths.js'
 */
