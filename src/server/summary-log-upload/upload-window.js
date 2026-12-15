import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'

/** The `code` of the backend's refusal once a year's uploads have closed. */
export const SUMMARY_LOG_UPLOADS_CLOSED = 'summary-log-uploads-closed'

/**
 * @typedef {{ keys: RegistrationKeys, year: Year, kind: LedgerKind }} SummaryLogUpload
 */

/**
 * The backend serves each window beside its upload address, registered-only or
 * accredited.
 * @param {SummaryLogUpload} upload
 * @returns {WindowAddress}
 */
export const summaryLogUploadWindowAddress = ({ keys, year, kind }) => ({
  type: 'summaryLogUploadWindows',
  path:
    kind === LEDGER_KINDS.ACCREDITED
      ? `${registrationPath(keys)}/accreditations/${year}/summary-log-upload-window`
      : `${registrationPath(keys)}/summary-log-upload-windows/${year}`
})

/**
 * @param {SummaryLogUpload} upload
 * @param {string} action
 * @returns {GatedWindow}
 */
export const summaryLogUploadWindowOf = (upload, action) => ({
  address: summaryLogUploadWindowAddress(upload),
  event: { action, reason: `year=${upload.year} kind=${upload.kind}` }
})

/**
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { GatedWindow, WindowAddress } from '#server/common/helpers/activity-window.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
