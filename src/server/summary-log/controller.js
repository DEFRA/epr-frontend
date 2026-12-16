import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { isRegisteredOnlyProcessingType } from '#domain/summary-logs/meta-fields.js'
import { hasWriteScope } from '#server/auth/scopes.js'
import { sessionNames } from '#server/common/constants/session-names.js'
import { summaryLogStatuses } from '#server/common/constants/statuses.js'
import {
  findActivityWindow,
  isActivityWindowOpen
} from '#server/common/helpers/activity-window.js'
import { fetchRegistrationWithAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { materialsHomepagePath } from '#server/common/helpers/organisations/registration-in-view.js'
import { fetchSummaryLogStatus } from '#server/common/helpers/upload/fetch-summary-log-status.js'
import { initiateSummaryLogUpload } from '#server/common/helpers/upload/initiate-summary-log-upload.js'
import { fetchAccreditationBalance } from '#server/common/helpers/waste-balance/fetch-accreditation-balance.js'
import { homePath } from '#server/organisations/home-page.js'
import {
  registrationPath as toRegistrationPath,
  summaryLogUploadPathUnder
} from '#server/reports/helpers/report-paths.js'
import { summaryLogUploadWindowAddress } from '#server/summary-log-upload/upload-window.js'
import { requiresResubmission } from './closed-period-changes.js'
import { renderCheckView } from './check-controller.js'
import { buildValidationFailuresViewModel } from './validation-failures-view-model.js'

/**
 * @import { UserSession } from '#server/auth/types/session.js'
 * @import { AccreditationNumber } from '#server/common/helpers/accreditation-number.js'
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { RegistrationWithAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
 * @import { TypedLogger } from '#server/common/helpers/logging/logger.js'
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */

/**
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { ProcessingType } from '#domain/summary-logs/meta-fields.js'
 * @import {
 *   AffectedLaterYearRows,
 *   LedgerAccreditation,
 *   LoadsByReportingPeriod,
 *   StoredSummaryLog,
 *   SummaryLogParams,
 *   SummaryLogsSession,
 *   ValidationResponse
 * } from './types.js'
 */

/**
 * Context passed to every view resolver. Fields populated depend on the
 * backend status, so all data-bearing properties are optional and each
 * resolver destructures only what it needs.
 * @typedef {{
 *   status: string,
 *   validation?: ValidationResponse,
 *   accreditationNumber?: AccreditationNumber,
 *   affectedLaterYearRows?: AffectedLaterYearRows,
 *   ledgerAccreditation?: LedgerAccreditation,
 *   loadsByReportingPeriod?: LoadsByReportingPeriod,
 *   processingType?: ProcessingType,
 *   organisationNumber: OrganisationNumber,
 *   registrationPath: string,
 *   summaryLogId: string,
 *   pollUrl: string,
 *   uploadUrl?: string,
 *   cancelUrl: string,
 *   wasteBalance?: number,
 *   year?: Year,
 *   uploadsClosedMessage?: string
 * }} RenderContext
 */

/**
 * Optional fields because this also holds the session's submit response and the
 * not-yet-stored placeholder, which carry only a status.
 * @typedef {Partial<StoredSummaryLog> & { status: string }} StatusData
 */

/**
 * The render context of a summary log that passed validation, whether validated
 * or submitted. The backend guarantees its processing type and year, so both
 * are required here, narrowed at the render boundary by toValidatedContext.
 * @typedef {RenderContext & { processingType: ProcessingType, year: Year }} ValidatedRenderContext
 */

const PROCESSING_STATES = new Set([
  summaryLogStatuses.preprocessing,
  summaryLogStatuses.validating,
  summaryLogStatuses.submitting
])

const REUPLOAD_STATES = new Set([
  summaryLogStatuses.invalid,
  summaryLogStatuses.rejected,
  summaryLogStatuses.validationFailed,
  summaryLogStatuses.submissionFailed
])

/**
 * The statuses whose page offers a session that can write a Submit or a
 * re-upload, so they show read-only once the year's uploads have closed.
 */
const STATUSES_OFFERING_SUBMIT_OR_REUPLOAD = new Set([
  summaryLogStatuses.validated,
  ...REUPLOAD_STATES
])

const VIEW_NAME = 'summary-log/progress'
const SUBMITTING_VIEW_NAME = 'summary-log/submitting'
const SUCCESS_VIEW_NAME = 'summary-log/success'
const SUPERSEDED_VIEW_NAME = 'summary-log/superseded'
const VALIDATION_FAILURES_VIEW_NAME = 'summary-log/validation-failures'
const PAGE_TITLE_KEY = 'summary-log:pageTitle'

/**
 * Gets view data for progress page (processing or error states)
 * @param {(key: string) => string} localise - The i18n translation function
 * @param {string} status - Backend status
 * @returns {{heading: string, message: string, isProcessing: boolean}}
 */
const getProgressViewData = (localise, status) => {
  if (PROCESSING_STATES.has(status)) {
    return {
      heading: localise('summary-log:processingHeading'),
      message: localise('summary-log:processingMessage'),
      isProcessing: true
    }
  }

  // Fallback for unexpected statuses (should not occur in normal flow)
  return {
    heading: localise('summary-log:errorHeading'),
    message: localise('summary-log:errorMessage'),
    isProcessing: false
  }
}

/**
 * Gets status data from session (if fresh) or backend API
 * @param {HapiRequest} request - Hapi request object
 * @param {RegistrationKeys} keys
 * @param {string} summaryLogId - Summary log ID
 * @param {BackendToken} backendToken
 * @returns {Promise<StatusData>}
 */
const getStatusData = async (request, keys, summaryLogId, backendToken) => {
  /** @type {SummaryLogsSession | null} */
  const storedSession = request.yar.get(sessionNames.summaryLogs)
  const summaryLogsSession = storedSession ?? {}
  const freshDataMap = summaryLogsSession.freshDataMap
  const freshData = freshDataMap?.[summaryLogId]

  /** @type {StatusData} */
  const data =
    freshData ??
    (await fetchSummaryLogStatus(keys, summaryLogId, { backendToken }))

  if (freshDataMap !== undefined && summaryLogId in freshDataMap) {
    const { [summaryLogId]: _, ...remainingMap } = freshDataMap // NOSONAR(javascript:S1481) intentional discard via destructure-rest
    request.yar.set(sessionNames.summaryLogs, {
      ...summaryLogsSession,
      freshDataMap: remainingMap
    })
  }

  const {
    accreditationNumber,
    affectedLaterYearRows,
    ledgerAccreditation,
    loadsByReportingPeriod,
    processingType,
    status,
    validation,
    year
  } = data

  return {
    accreditationNumber,
    affectedLaterYearRows,
    ledgerAccreditation,
    loadsByReportingPeriod,
    processingType,
    status,
    validation,
    year
  }
}

/**
 * The submit response carries no year, but every summary log the backend
 * serves does, so a missing year where one is read is a contract violation.
 * @param {Year | undefined} value
 * @returns {Year}
 */
const requiredYear = (value) => {
  if (value === undefined) {
    throw new Error('Expected year for summary log')
  }

  return value
}

/** @type {ReadonlySet<unknown>} */
const ledgerKinds = new Set(Object.values(LEDGER_KINDS))

/**
 * Logs stored before the backend stamped their ledger answer without one, and
 * the status read keeps a value failing its schema; we refuse to guess either.
 * @param {LedgerAccreditation | undefined} value
 * @returns {LedgerKind}
 */
const requiredLedgerKind = (value) => {
  if (!ledgerKinds.has(value?.kind)) {
    throw new Error('Expected a known ledgerAccreditation for summary log')
  }

  return /** @type {LedgerKind} */ (value?.kind)
}

/**
 * Renders the submitting page while submission is in progress
 * @param {ResponseToolkit} h - Hapi response toolkit
 * @param {(key: string) => string} localise - i18n localisation function
 * @param {RenderContext} context - View context
 * @returns {ResponseObject} Hapi view response
 */
const renderSubmittingView = (h, localise, { pollUrl }) => {
  return h.view(SUBMITTING_VIEW_NAME, {
    pageTitle: localise(PAGE_TITLE_KEY),
    heading: localise('summary-log:submittingHeading'),
    message: localise('summary-log:submittingMessage'),
    isProcessing: true,
    shouldPoll: true,
    pollUrl
  })
}

/**
 * Renders the success page after successful submission
 * @param {ResponseToolkit} h - Hapi response toolkit
 * @param {(key: string, params?: object) => string} localise - i18n localisation function
 * @param {ValidatedRenderContext & { organisationPath: string }} context - View context
 * @returns {ResponseObject} Hapi view response
 */
const renderSuccessView = (
  h,
  localise,
  {
    organisationPath,
    registrationPath,
    wasteBalance,
    loadsByReportingPeriod,
    year
  }
) => {
  const heading = localise('summary-log:successHeading', { year })

  return h.view(SUCCESS_VIEW_NAME, {
    pageTitle: heading,
    heading,
    organisationPath,
    registrationPath,
    reportsUrl: `${registrationPath}/reports/${year}`,
    wasteBalance,
    showFurtherAction: requiresResubmission(loadsByReportingPeriod)
  })
}

/**
 * Renders the superseded page for summary logs replaced by a newer upload
 * @param {ResponseToolkit} h - Hapi response toolkit
 * @param {(key: string) => string} localise - i18n localisation function
 * @param {RenderContext} context - View context
 * @returns {ResponseObject} Hapi view response
 */
const renderSupersededView = (
  h,
  localise,
  { organisationNumber, registrationPath, year }
) => {
  return h.view(SUPERSEDED_VIEW_NAME, {
    pageTitle: localise(PAGE_TITLE_KEY),
    organisationPath: homePath(organisationNumber, {
      year: requiredYear(year)
    }),
    registrationPath
  })
}

/**
 * Renders the validation failures page for invalid summary logs
 * @param {ResponseToolkit} h - Hapi response toolkit
 * @param {(key: string, params?: object) => string} localise - i18n localisation function
 * @param {RenderContext} context - View context
 * @returns {ResponseObject} Hapi view response
 */
const renderValidationFailuresView = (
  h,
  localise,
  {
    validation,
    uploadUrl,
    cancelUrl,
    year,
    ledgerAccreditation,
    uploadsClosedMessage
  }
) => {
  const { errorRecords, issues, description1, description2 } =
    buildValidationFailuresViewModel(localise, validation, {
      year: requiredYear(year),
      kind: requiredLedgerKind(ledgerAccreditation)
    })

  return h.view(VALIDATION_FAILURES_VIEW_NAME, {
    pageTitle: localise(PAGE_TITLE_KEY),
    heading: localise('summary-log:validationFailuresHeading'),
    description1,
    description2,
    errorRecords,
    issues,
    fileUploadLabel: localise('summary-log:reuploadFileLabel'),
    buttonText: localise('summary-log:reuploadButtonText'),
    cancelUrl,
    cancelButtonText: localise('summary-log:cancelButtonText'),
    uploadUrl,
    uploadsClosedMessage
  })
}

/**
 * Renders the progress page for processing states or unexpected statuses
 * @param {ResponseToolkit} h - Hapi response toolkit
 * @param {(key: string) => string} localise - i18n localisation function
 * @param {RenderContext} context - View context
 * @returns {ResponseObject} Hapi view response
 */
const renderProgressView = (h, localise, { status, pollUrl }) => {
  const viewData = getProgressViewData(localise, status)

  return h.view(VIEW_NAME, {
    ...viewData,
    pageTitle: localise(PAGE_TITLE_KEY),
    shouldPoll: PROCESSING_STATES.has(status),
    pollUrl
  })
}

/**
 * View resolver mapping - maps backend statuses to their render functions
 * @type {Record<string, (
 *   h: ResponseToolkit,
 *   localise: (key: string, params?: object) => string,
 *   context: RenderContext
 * ) => ResponseObject>}
 */
const viewResolvers = {
  [summaryLogStatuses.submitting]: renderSubmittingView,
  [summaryLogStatuses.superseded]: renderSupersededView,
  [summaryLogStatuses.invalid]: renderValidationFailuresView,
  [summaryLogStatuses.rejected]: renderValidationFailuresView,
  [summaryLogStatuses.validationFailed]: renderValidationFailuresView,
  [summaryLogStatuses.submissionFailed]: renderValidationFailuresView
}

/**
 * Narrows the render context of a summary log that passed validation. A missing
 * processing type or year is a contract violation we fail loudly on here, at
 * the boundary, rather than letting the render paths treat the operator as
 * accredited or link to no year.
 * @param {RenderContext} context
 * @returns {ValidatedRenderContext}
 */
const toValidatedContext = (context) => {
  if (context.processingType === undefined) {
    throw new Error('Expected processingType for validated summary log')
  }

  return {
    ...context,
    processingType: context.processingType,
    year: requiredYear(context.year)
  }
}

const PASSED_VALIDATION_STATES = new Set([
  summaryLogStatuses.validated,
  summaryLogStatuses.submitted
])

/**
 * Renders the check page or the success page.
 * @param {ResponseToolkit} h
 * @param {(key: string, params?: object) => string} localise
 * @param {RenderContext} renderContext
 * @param {{ keys: RegistrationKeys, session: UserSession, logger: TypedLogger }} reader
 * @returns {Promise<ResponseObject>}
 */
const renderPassedValidationView = async (
  h,
  localise,
  renderContext,
  { keys, session, logger }
) => {
  const context = toValidatedContext(renderContext)

  const { wasteBalance } = isRegisteredOnlyProcessingType(
    context.processingType
  )
    ? {}
    : await getWasteBalanceData(
        await fetchRegistrationWithAccreditation(
          { ...keys, year: context.year },
          session.backendToken
        ),
        context.year,
        session,
        logger
      )

  const pageContext = {
    ...context,
    organisationPath: homePath(context.organisationNumber, {
      year: context.year
    }),
    wasteBalance
  }

  if (context.status !== summaryLogStatuses.validated) {
    return renderSuccessView(h, localise, pageContext)
  }

  const homepagePath = materialsHomepagePath(keys, {
    year: context.year,
    kind: requiredLedgerKind(context.ledgerAccreditation)
  })

  return renderCheckView(h, localise, {
    ...pageContext,
    uploadPath: summaryLogUploadPathUnder(homepagePath)
  })
}

/**
 * @param {RegistrationKeys} keys
 * @param {{ year: Year, kind: LedgerKind }} homepage - The summary log's year and ledger
 * @param {string} redirectUrl - URL to redirect to after upload (with {summaryLogId} placeholder)
 * @param {{ session: UserSession, canUpload: boolean }} uploader
 * @returns {Promise<{cancelUrl: string, uploadUrl?: string}>}
 */
const getReuploadLinks = async (
  keys,
  homepage,
  redirectUrl,
  { session, canUpload }
) => {
  const cancelUrl = materialsHomepagePath(keys, homepage)

  // Asking for an upload URL creates a summary log, so this GET writes. A
  // session that cannot upload, for want of write scope or because the year's
  // uploads have closed, reads the page without one; the re-upload form is hidden.
  if (!canUpload) {
    return { cancelUrl }
  }

  const { uploadUrl } = await initiateSummaryLogUpload({
    keys,
    year: homepage.year,
    accredited: homepage.kind === LEDGER_KINDS.ACCREDITED,
    redirectUrl,
    backendToken: session.backendToken
  })

  return { cancelUrl, uploadUrl }
}

/**
 * The current balance of the operator's accreditation for the summary log's
 * year, or an empty object when it has no live one.
 * @param {RegistrationWithAccreditation} registrationWithAccreditation - for the summary log's year
 * @param {Year} summaryLogYear
 * @param {UserSession} session
 * @param {TypedLogger} logger - Request logger
 * @returns {Promise<{wasteBalance?: number}>}
 */
const getWasteBalanceData = async (
  { organisation, accreditation },
  summaryLogYear,
  session,
  logger
) => {
  if (!accreditation) {
    return {}
  }

  const balance = await fetchAccreditationBalance({
    organisationNumber: organisation.organisationNumber,
    year: summaryLogYear,
    accreditationNumber: accreditation.accreditationNumber,
    backendToken: session.backendToken,
    logger
  })

  return balance ? { wasteBalance: balance.availableAmount } : {}
}

/**
 * Whether a session that can write is looking at a Submit or re-upload page of
 * a year whose uploads have closed. A session without write scope reads no
 * window.
 * @param {UserSession} session
 * @param {{ keys: RegistrationKeys, status: string, year?: Year, ledgerAccreditation?: LedgerAccreditation }} summaryLog
 * @returns {Promise<boolean>}
 */
const isUploadWindowClosedFor = async (
  session,
  { keys, status, year, ledgerAccreditation }
) =>
  hasWriteScope(session) &&
  STATUSES_OFFERING_SUBMIT_OR_REUPLOAD.has(status) &&
  !isActivityWindowOpen(
    await findActivityWindow(
      summaryLogUploadWindowAddress({
        keys,
        year: requiredYear(year),
        kind: requiredLedgerKind(ledgerAccreditation)
      }),
      session.backendToken
    )
  )

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const summaryLogUploadProgressController = {
  /**
   * @param {HapiRequest & { params: SummaryLogParams }} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    const localise = request.t
    const { summaryLogId, ...keys } = request.params

    const session = request.auth.credentials

    const {
      accreditationNumber,
      affectedLaterYearRows,
      ledgerAccreditation,
      loadsByReportingPeriod,
      processingType,
      status,
      validation,
      year
    } = await getStatusData(request, keys, summaryLogId, session.backendToken)

    const isUploadWindowClosed = await isUploadWindowClosedFor(session, {
      keys,
      status,
      year,
      ledgerAccreditation
    })

    const registrationPath = toRegistrationPath(keys)
    const pollUrl = `${registrationPath}/summary-logs/${summaryLogId}`
    const redirectUrl = `${registrationPath}/summary-logs/{summaryLogId}`

    const { uploadUrl, cancelUrl } = REUPLOAD_STATES.has(status)
      ? await getReuploadLinks(
          keys,
          {
            year: requiredYear(year),
            kind: requiredLedgerKind(ledgerAccreditation)
          },
          redirectUrl,
          {
            session,
            canUpload: hasWriteScope(session) && !isUploadWindowClosed
          }
        )
      : { cancelUrl: registrationPath }

    /** @type {RenderContext} */
    const context = {
      status,
      validation,
      accreditationNumber,
      affectedLaterYearRows,
      ledgerAccreditation,
      loadsByReportingPeriod,
      processingType,
      organisationNumber: keys.organisationNumber,
      registrationPath,
      summaryLogId,
      pollUrl,
      uploadUrl,
      cancelUrl,
      year,
      uploadsClosedMessage: isUploadWindowClosed
        ? localise('registrations:summaryLogUploadsClosed', { year })
        : undefined
    }

    if (PASSED_VALIDATION_STATES.has(status)) {
      return renderPassedValidationView(h, localise, context, {
        keys,
        session,
        logger: request.logger
      })
    }

    const resolver = viewResolvers[status] ?? renderProgressView

    return resolver(h, localise, context)
  }
}

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 */
