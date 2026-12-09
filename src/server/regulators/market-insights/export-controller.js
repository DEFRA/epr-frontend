import { backend } from '#server/common/helpers/backend-client.js'
import { path } from '#server/common/helpers/url-path.js'

import { offeredPeriod } from './helpers/offered-period.js'

/**
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { ResponseToolkit } from '@hapi/hapi'
 */

const DEFAULT_CONTENT_TYPE = 'application/zip'

/**
 * Serves every figure behind the market insights pages as a zip of CSVs.
 *
 * The backend builds the zip inside the request and this passes the body
 * straight through, so nothing is held here and nothing is stored. The
 * response takes tens of seconds, which is accepted: one regulator asks for it
 * at a time, rarely, and knows they asked.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
export const marketInsightsExportController = {
  /**
   * @param {HapiRequest & { params: { year: Year } }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { backendToken } = request.auth.credentials
    const { year, month } = offeredPeriod(request)

    const { body, contentDisposition, contentType } = await backend(
      backendToken
    ).stream(path`/v1/market-insights/${year}/monthly/${month}/export.zip`)

    const response = h.response(body).type(contentType ?? DEFAULT_CONTENT_TYPE)

    return contentDisposition
      ? response.header('Content-Disposition', contentDisposition)
      : response
  }
}
