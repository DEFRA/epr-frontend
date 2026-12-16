import { isBackendRefusalWithCode } from '#server/common/helpers/activity-window.js'
import { materialsHomepagePath } from '#server/common/helpers/organisations/registration-in-view.js'
import { SUMMARY_LOG_UPLOADS_CLOSED } from '#server/summary-log-upload/upload-window.js'

const VIEW_NAME = 'summary-log/upload-window-closed'

/**
 * @param {{ output?: { payload?: unknown } }} error
 */
export const isUploadWindowClosedRefusal = (error) =>
  isBackendRefusalWithCode(error, SUMMARY_LOG_UPLOADS_CLOSED)

/**
 * Makes the write while the year's summary log upload window is open, and
 * answers `whenClosed` once the backend refuses because it has closed.
 * @template Written, Closed
 * @param {() => Promise<Written>} write
 * @param {() => Closed} whenClosed
 * @returns {Promise<Written | Closed>}
 */
export const whileUploadWindowOpen = async (write, whenClosed) => {
  try {
    return await write()
  } catch (error) {
    if (isUploadWindowClosedRefusal(error)) {
      return whenClosed()
    }
    throw error
  }
}

/**
 * The page a summary log address answers once its year's upload window has
 * closed.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @param {SummaryLogUploadWindowKey} upload
 * @returns {ResponseObject}
 */
export const uploadWindowClosedPage = (request, h, { keys, year, kind }) => {
  const localise = request.t
  const heading = localise('summary-log:uploadWindowClosedHeading', { year })

  return h.view(VIEW_NAME, {
    pageTitle: heading,
    heading,
    body: localise('registrations:summaryLogUploadsClosed', { year }),
    homePath: request.localiseUrl(materialsHomepagePath(keys, { year, kind })),
    homeLinkText: localise('summary-log:returnToHome')
  })
}

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { SummaryLogUploadWindowKey } from '#server/summary-log-upload/upload-window.js'
 */
