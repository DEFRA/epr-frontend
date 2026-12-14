/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { BackendStream } from './backend-client.js'
 */

const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8'

/**
 * @param {ResponseToolkit} h
 * @param {BackendStream} download
 */
export const downloadResponse = (
  h,
  { body, contentDisposition, contentType }
) => {
  const response = h.response(body).type(contentType ?? CSV_CONTENT_TYPE)

  return contentDisposition
    ? response.header('Content-Disposition', contentDisposition)
    : response
}
