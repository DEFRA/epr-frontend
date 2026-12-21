import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { readActivityWindowOrNone } from '#server/common/helpers/activity-window.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

/** The `code` of the backend's refusal once a year's uploads have closed. */
export const SUMMARY_LOG_UPLOADS_CLOSED = 'summary-log-uploads-closed'

/**
 * @typedef {{ keys: RegistrationKeys, year: Year, kind: LedgerKind }} SummaryLogUploadWindowKey
 */

/** @type {Record<LedgerKind, (keys: RegistrationKeys, year: Year) => string>} */
const UPLOAD_WINDOW_PATH = {
  [LEDGER_KINDS.ACCREDITED]: (keys, year) =>
    `${registrationPath(keys)}/accreditations/${year}/summary-log-upload-window`,
  [LEDGER_KINDS.REGISTERED_ONLY]: (keys, year) =>
    `${registrationPath(keys)}/summary-log-upload-windows/${year}`
}

/**
 * The backend serves each window beside its upload address, registered-only or
 * accredited.
 * @param {SummaryLogUploadWindowKey} key
 * @returns {ActivityWindowAddress}
 */
export const summaryLogUploadWindowAddress = ({ keys, year, kind }) => ({
  type: 'summaryLogUploadWindows',
  path: UPLOAD_WINDOW_PATH[kind](keys, year)
})

/**
 * @param {SummaryLogUploadWindowKey & { backendToken: BackendToken, logger: TypedLogger }} params
 * @returns {Promise<ActivityWindow | null>}
 */
export const readSummaryLogUploadWindow = ({ backendToken, logger, ...key }) =>
  readActivityWindowOrNone(
    summaryLogUploadWindowAddress(key),
    { backendToken, logger },
    {
      message: 'Failed to read the summary log upload window',
      event: {
        action: 'read_summary_log_upload_window',
        reason: `year=${key.year} kind=${key.kind}`
      }
    }
  )

/**
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { ActivityWindow, ActivityWindowAddress } from '#server/common/helpers/activity-window.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { TypedLogger } from '#server/common/helpers/logging/logger.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
