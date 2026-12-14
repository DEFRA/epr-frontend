/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { BackendStream } from './backend-client.js'
 */

export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8'

/**
 * @param {ResponseToolkit} h
 * @param {BackendStream} download
 * @param {string} defaultContentType
 */
export const downloadResponse = (
  h,
  { body, contentDisposition, contentType },
  defaultContentType
) => {
  const response = h.response(body).type(contentType ?? defaultContentType)

  return contentDisposition
    ? response.header('Content-Disposition', contentDisposition)
    : response
}
