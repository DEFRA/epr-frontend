import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { materialsHomepage } from '#server/common/helpers/organisations/registration-in-view.js'
import { findPrnIssuingWindow } from '#server/prns/issuing-window.js'
import { readSummaryLogUploadWindow } from '#server/summary-log-upload/upload-window.js'

/**
 * Each window of a registration's year. A window is null where the year has
 * no such window or the backend has none. A summary log upload window that
 * cannot be read is null too; a PRN issuing window that cannot be read fails
 * the page.
 * @typedef {{
 *   summaryLogUploads: ActivityWindow | null,
 *   prnIssuing: TimedActivityWindow | null
 * }} ActivityWindows
 */

/** @type {Readonly<ActivityWindows>} */
export const NO_ACTIVITY_WINDOWS = Object.freeze({
  summaryLogUploads: null,
  prnIssuing: null
})

/**
 * Every window of a registration's year, each read once: summary log uploads
 * where it has standing and the session reads them, PRN issuing where it is
 * accredited.
 * @param {{
 *   keys: RegistrationKeys,
 *   registration: RegistrationView,
 *   year: Year,
 *   readsSummaryLogUploads: boolean,
 *   backendToken: BackendToken,
 *   logger: TypedLogger
 * }} params
 * @returns {Promise<ActivityWindows>}
 */
export const readActivityWindows = async ({
  keys,
  registration,
  year,
  readsSummaryLogUploads,
  backendToken,
  logger
}) => {
  const homepage = materialsHomepage(keys, registration, year)

  if (homepage === null) {
    return NO_ACTIVITY_WINDOWS
  }

  const [summaryLogUploads, prnIssuing] = await Promise.all([
    readsSummaryLogUploads
      ? readSummaryLogUploadWindow({
          keys,
          year,
          kind: homepage.kind,
          backendToken,
          logger
        })
      : null,
    homepage.kind === LEDGER_KINDS.ACCREDITED
      ? findPrnIssuingWindow({ keys, year }, backendToken)
      : null
  ])

  return { summaryLogUploads, prnIssuing }
}

/**
 * @import { ActivityWindow, TimedActivityWindow } from '#server/common/helpers/activity-window.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { TypedLogger } from '#server/common/helpers/logging/logger.js'
 * @import { RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */
