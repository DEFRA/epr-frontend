/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { BackendStream } from './backend-client.js'
 */

const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8'

/**
 * @param {ResponseToolkit} h
 * @param {BackendStream} download
 * @param {string} [defaultContentType]
 */
export const downloadResponse = (
  h,
  { body, contentDisposition, contentType },
  defaultContentType = CSV_CONTENT_TYPE
) => {
  const response = h.response(body).type(contentType ?? defaultContentType)

  return contentDisposition
    ? response.header('Content-Disposition', contentDisposition)
    : response
}
