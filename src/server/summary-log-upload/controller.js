import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { hasWriteScope } from '#server/auth/scopes.js'
import { sessionNames } from '#server/common/constants/session-names.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import { fetchRegistration } from '#server/common/helpers/organisations/fetch-registration.js'
import {
  defaultMaterialsHomepagePath,
  materialsHomepagePath
} from '#server/common/helpers/organisations/registration-in-view.js'
import { redirectPreservingMethod } from '#server/common/helpers/redirect-preserving-method.js'
import { initiateSummaryLogUpload } from '#server/common/helpers/upload/initiate-summary-log-upload.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  paramsOrNotFound,
  yearParamsSchema
} from '#server/registrations/details/helpers/params-validation.js'
import {
  registrationPath as toRegistrationPath,
  summaryLogUploadPathUnder
} from '#server/reports/helpers/report-paths.js'
import { summaryLogUploadAttempt } from '#server/summary-log/summary-log-upload-attempt.js'
import {
  uploadWindowClosedPage,
  whileUploadWindowOpen
} from '#server/summary-log/upload-window-closed.js'
import { incompleteLoadsDownloadUrl } from '#server/summary-log-upload/incomplete-loads.js'
import { yearBefore } from '#server/common/helpers/year.js'

const yearOrNotFound = paramsOrNotFound(yearParamsSchema, {
  message: 'Summary log upload not found',
  code: errorCodes.registrationNotFound,
  action: 'start_summary_log_upload',
  reason: 'the address holds no such organisation number or year'
})

/**
 * @param {HapiRequest} request
 * @param {string} summaryLogId
 * @param {Year} year
 */
const rememberUploadYear = (request, summaryLogId, year) => {
  /** @type {SummaryLogsSession} */
  const stored = request.yar.get(sessionNames.summaryLogs) ?? {}

  request.yar.set(sessionNames.summaryLogs, {
    ...stored,
    yearBySummaryLogId: { ...stored.yearBySummaryLogId, [summaryLogId]: year }
  })
}

/**
 * @param {HapiRequest} request
 * @param {ResponseToolkit} h
 * @param {{ keys: RegistrationKeys, year: Year, accredited: boolean, homepagePath: string, incompleteLoadsUrl: Promise<string | undefined> }} page
 */
const uploadPage = async (
  request,
  h,
  { keys, year, accredited, homepagePath, incompleteLoadsUrl }
) => {
  const localise = request.t
  const session = request.auth.credentials

  // Starting an upload creates a summary log, so this GET writes. A session
  // holding no write scope reads the page without one; the form is hidden.
  const upload = hasWriteScope(session)
    ? await initiateSummaryLogUpload({
        keys,
        year,
        accredited,
        redirectUrl: `${toRegistrationPath(keys)}/summary-logs/{summaryLogId}`,
        backendToken: session.backendToken
      })
    : undefined

  if (upload) {
    rememberUploadYear(request, upload.summaryLogId, year)
    await metrics.journey.start(
      request,
      JOURNEY.uploadSummaryLog,
      summaryLogUploadAttempt({
        registrationNumber: keys.registrationNumber,
        year
      })
    )
  }

  return h.view('summary-log-upload/index', {
    pageTitle: localise('summary-log-upload:pageTitle', { year }),
    heading: localise('summary-log-upload:heading', { year }),
    caption: localise('summary-log-upload:caption'),
    introText: localise('summary-log-upload:introText'),
    uploadUrl: upload?.uploadUrl,
    backUrl: request.localiseUrl(homepagePath),
    year,
    previousYear: yearBefore(year),
    incompleteLoadsUrl: await incompleteLoadsUrl
  })
}

/**
 * The upload page under one kind of materials homepage, which it links back to.
 * @param {{ accredited: boolean }} options
 * @returns {Partial<HapiServerRoute<HapiRequest>>}
 */
const summaryLogUploadController = ({ accredited }) => ({
  options: { validate: yearOrNotFound },
  /**
   * @param {HapiRequest & { params: RegistrationYearKeys }} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    const localise = request.t
    const { year, ...keys } = request.params
    const { organisationNumber, registrationNumber } = keys
    const kind = accredited
      ? LEDGER_KINDS.ACCREDITED
      : LEDGER_KINDS.REGISTERED_ONLY
    const homepagePath = materialsHomepagePath(keys, { year, kind })

    const session = request.auth.credentials

    await fetchRegistration({ ...keys, backendToken: session.backendToken })

    const incompleteLoadsUrl = incompleteLoadsDownloadUrl(request, {
      keys,
      year: yearBefore(year),
      accredited
    })

    try {
      return await whileUploadWindowOpen(
        () =>
          uploadPage(request, h, {
            keys,
            year,
            accredited,
            homepagePath,
            incompleteLoadsUrl
          }),
        () => uploadWindowClosedPage(request, h, { keys, year, kind })
      )
    } catch (err) {
      request.logger.error({
        message: 'Failed to initiate summary log upload',
        err,
        event: {
          category: 'upload',
          action: 'summary-log-upload-failed',
          reference: `organisationNumber=${organisationNumber}, registrationNumber=${registrationNumber}`
        }
      })

      return h.view('error/index', {
        pageTitle: localise('summary-log-upload:errorPageTitle'),
        heading: localise('summary-log-upload:errorHeading'),
        message: localise('summary-log-upload:errorGeneric')
      })
    }
  }
})

/**
 * Sends an address without a year on to the upload page under the materials
 * homepage the registration's own address would open.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const summaryLogUploadRedirectController = {
  /**
   * @param {HapiRequest & { params: RegistrationKeys }} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    const keys = request.params
    const { registration } = await fetchRegistration({
      ...keys,
      backendToken: request.auth.credentials.backendToken
    })

    return redirectPreservingMethod(
      request,
      h,
      summaryLogUploadPathUnder(
        defaultMaterialsHomepagePath(keys, registration)
      )
    )
  }
}

export { summaryLogUploadController, summaryLogUploadRedirectController }

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { RegistrationKeys, RegistrationYearKeys } from '#server/reports/helpers/report-paths.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { SummaryLogsSession } from '#server/summary-log/types.js'
 */
