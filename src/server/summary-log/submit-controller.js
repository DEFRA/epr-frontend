import { submitSummaryLog } from '#server/common/helpers/summary-log/submit-summary-log.js'
import { fetchSummaryLogStatus } from '#server/common/helpers/upload/fetch-summary-log-status.js'
import { sessionNames } from '#server/common/constants/session-names.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import { homePath } from '#server/organisations/home-page.js'
import { registrationPath } from '#server/reports/helpers/report-paths.js'
import { requiredLedgerKind } from './required-fields.js'
import { summaryLogUploadAttempt } from './summary-log-upload-attempt.js'
import {
  isUploadWindowClosedRefusal,
  uploadWindowClosedPage
} from './upload-window-closed.js'

const UPLOAD_CONFLICT_VIEW = 'summary-log/upload-conflict'
const PAGE_TITLE_KEY = 'summary-log:pageTitle'

/**
 * The submit response names no year or ledger, so the closed page reads them
 * from the summary log.
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @param {{ keys: RegistrationKeys, summaryLogId: string, backendToken: BackendToken }} refused
 */
const uploadWindowClosedPageFor = async (
  request,
  h,
  { keys, summaryLogId, backendToken }
) => {
  const summaryLog = await fetchSummaryLogStatus(keys, summaryLogId, {
    backendToken
  })

  if (!('year' in summaryLog)) {
    throw new Error('Expected a stored summary log')
  }

  return uploadWindowClosedPage(request, h, {
    keys,
    year: summaryLog.year,
    kind: requiredLedgerKind(summaryLog.ledgerAccreditation)
  })
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const submitSummaryLogController = {
  /**
   * @param {HapiRequest & { params: SummaryLogParams }} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    const localise = request.t
    const { summaryLogId, ...keys } = request.params

    const redirectUrl = `${registrationPath(keys)}/summary-logs/${summaryLogId}`

    /** @type {SummaryLogsSession | null} */
    const storedSession = request.yar.get(sessionNames.summaryLogs)
    const summaryLogsSession = storedSession ?? {}

    if (summaryLogsSession.freshDataMap?.[summaryLogId]) {
      return h.redirect(redirectUrl)
    }

    const session = request.auth.credentials

    try {
      const responseData = await submitSummaryLog(
        keys,
        summaryLogId,
        session.backendToken
      )

      const { [summaryLogId]: year, ...yearBySummaryLogId } =
        summaryLogsSession.yearBySummaryLogId ?? {}

      request.yar.set(sessionNames.summaryLogs, {
        ...summaryLogsSession,
        freshDataMap: {
          ...summaryLogsSession.freshDataMap,
          [summaryLogId]: responseData
        },
        yearBySummaryLogId
      })

      if (year !== undefined) {
        await metrics.journey.end(
          request,
          JOURNEY.uploadSummaryLog,
          summaryLogUploadAttempt({
            registrationNumber: keys.registrationNumber,
            year
          })
        )
      }

      return h.redirect(redirectUrl)
    } catch (err) {
      // The page offered Submit before the deadline, but the backend's clock
      // has since closed the year.
      if (isUploadWindowClosedRefusal(err)) {
        return uploadWindowClosedPageFor(request, h, {
          keys,
          summaryLogId,
          backendToken: session.backendToken
        })
      }

      if (err.output?.statusCode === statusCodes.conflict) {
        const summaryLog = await fetchSummaryLogStatus(keys, summaryLogId, {
          backendToken: session.backendToken
        }).catch((statusErr) => {
          request.logger.warn({
            message:
              'Failed to fetch summary log status for the upload conflict page; linking home without a year',
            err: statusErr
          })
          return { status: 'unknown' }
        })

        return h.view(UPLOAD_CONFLICT_VIEW, {
          pageTitle: localise(PAGE_TITLE_KEY),
          organisationPath: homePath(keys.organisationNumber, {
            year: 'year' in summaryLog ? summaryLog.year : undefined
          })
        })
      }

      throw err
    }
  }
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 * @import { SummaryLogParams, SummaryLogsSession } from './types.js'
 */
