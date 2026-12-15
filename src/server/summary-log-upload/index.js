import { summaryLogUploadPathUnder } from '#server/reports/helpers/report-paths.js'
import {
  summaryLogUploadController,
  summaryLogUploadRedirectController
} from '#server/summary-log-upload/controller.js'
import { incompleteLoadsDownloadController } from '#server/summary-log-upload/incomplete-loads-download-controller.js'
import { incompleteLoadsRecordsPathUnder } from '#server/summary-log-upload/incomplete-loads.js'
import { summaryLogUploadWindowGate } from '#server/summary-log-upload/upload-window.js'
import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { openWhileActivityWindowOpen } from '#server/common/helpers/activity-window.js'

const registrationPath =
  '/organisations/{organisationNumber}/registrations/{registrationNumber}'

/**
 * The upload page for a year, answering not found once its window has closed:
 * opening it creates a summary log.
 * @param {{ accredited: boolean }} options
 */
const uploadPageWhileActivityWindowOpen = ({ accredited }) =>
  openWhileActivityWindowOpen(
    summaryLogUploadController({ accredited }),
    (request) => {
      const { year, ...keys } = /** @type {RegistrationYearKeys} */ (
        request.params
      )
      return summaryLogUploadWindowGate(
        {
          keys,
          year,
          kind: accredited
            ? LEDGER_KINDS.ACCREDITED
            : LEDGER_KINDS.REGISTERED_ONLY
        },
        'start_summary_log_upload'
      )
    }
  )

export const summaryLogUpload = {
  plugin: {
    name: 'summary-log-upload',
    register(server) {
      server.route([
        {
          ...summaryLogUploadRedirectController,
          method: 'GET',
          path: summaryLogUploadPathUnder(registrationPath)
        },
        {
          ...uploadPageWhileActivityWindowOpen({ accredited: false }),
          method: 'GET',
          path: summaryLogUploadPathUnder(`${registrationPath}/{year}`)
        },
        {
          ...uploadPageWhileActivityWindowOpen({ accredited: true }),
          method: 'GET',
          path: summaryLogUploadPathUnder(
            `${registrationPath}/accreditations/{year}`
          )
        },
        ...[false, true].map((accredited) => ({
          ...incompleteLoadsDownloadController({ accredited }),
          method: 'GET',
          path: incompleteLoadsRecordsPathUnder(registrationPath, {
            accredited,
            year: '{year}'
          })
        }))
      ])
    }
  }
}

/**
 * @import { ServerRegisterPluginObject } from '@hapi/hapi'
 * @import { RegistrationYearKeys } from '#server/reports/helpers/report-paths.js'
 */
