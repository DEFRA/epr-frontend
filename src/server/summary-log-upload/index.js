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
 * @param {LedgerKind} kind
 */
const uploadPageWhileActivityWindowOpen = (kind) =>
  openWhileActivityWindowOpen(
    summaryLogUploadController({
      accredited: kind === LEDGER_KINDS.ACCREDITED
    }),
    (request) => {
      const { year, ...keys } = /** @type {RegistrationYearKeys} */ (
        request.params
      )
      return summaryLogUploadWindowGate(
        { keys, year, kind },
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
          ...uploadPageWhileActivityWindowOpen(LEDGER_KINDS.REGISTERED_ONLY),
          method: 'GET',
          path: summaryLogUploadPathUnder(`${registrationPath}/{year}`)
        },
        {
          ...uploadPageWhileActivityWindowOpen(LEDGER_KINDS.ACCREDITED),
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
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { RegistrationYearKeys } from '#server/reports/helpers/report-paths.js'
 */
