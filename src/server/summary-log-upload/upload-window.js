import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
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
 * @param {SummaryLogUploadWindowKey} key
 * @param {string} action
 * @returns {ActivityWindowGate}
 */
export const summaryLogUploadWindowGate = (key, action) => ({
  address: summaryLogUploadWindowAddress(key),
  event: { action, reason: `year=${key.year} kind=${key.kind}` }
})

/**
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { ActivityWindowGate, ActivityWindowAddress } from '#server/common/helpers/activity-window.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
