import {
  getDisplayCodeFromErrorCode,
  TECHNICAL_ERROR_DISPLAY_CODE
} from '#server/common/constants/validation-codes.js'
import { VALIDATION_CODE } from '#server/common/enums/validation.js'
import { isCalendarDate } from '#server/common/helpers/calendar-date.js'
import {
  formatDate,
  formatDateShort
} from '#server/common/helpers/format-date.js'
import { isYear, yearOf } from '#server/common/helpers/year.js'
import { CADENCE } from '#server/reports/constants.js'
import { formatPeriodLabel } from '#server/reports/helpers/format-period-label.js'
import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { rowIdSchema } from '#domain/summary-logs/loads-schema.js'
import Joi from 'joi'
import partition from 'lodash-es/partition.js'

/**
 * @import {
 *   CellErrorCell,
 *   CellErrorRecord,
 *   Localise,
 *   LocatedCellFailure,
 *   RowId,
 *   ValidationFailure,
 *   ValidationResponse
 * } from './types.js'
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { CalendarDate } from '#server/common/helpers/calendar-date.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { PeriodRef } from './types.js'
 */

/** @typedef {{ year: Year, kind: LedgerKind }} SummaryLogLedger */

/**
 * @typedef {(
 *   failure: LocatedCellFailure,
 *   localise: Localise,
 *   ledger: SummaryLogLedger
 * ) => string | undefined} CellProblem
 */

const MAX_FILE_SIZE_MB = 100

// Front-end display slice: we render at most this many located cell errors in
// the table (the backend returns up to its own larger cap). When the true total
// (validation.counts.fatal) exceeds this, we tell the operator only the first N
// are shown.
const VALIDATION_ISSUE_DISPLAY_CAP = 50

const buildRowRemovedIssue = (rowRemovedFailures, localise) => {
  if (rowRemovedFailures.length === 0) {
    return []
  }

  const sheets = [
    ...new Set(
      rowRemovedFailures.map(({ location }) => location?.sheet ?? 'Unknown')
    )
  ]

  return [
    {
      type: 'sequentialRowRemoved',
      preamble: localise('summary-log:failure.SEQUENTIAL_ROW_REMOVED_PREAMBLE'),
      sheets,
      closing: localise('summary-log:failure.SEQUENTIAL_ROW_REMOVED_CLOSING')
    }
  ]
}

/**
 * @param {ValidationFailure} failure
 * @returns {boolean}
 */
const isTemplateYearMismatch = ({ errorCode, expected, actual }) =>
  errorCode === 'TEMPLATE_YEAR_MISMATCH' &&
  typeof expected === 'number' &&
  typeof actual === 'number'

const buildTemplateYearMismatchIssue = (yearMismatchFailures, localise) => {
  if (yearMismatchFailures.length === 0) {
    return []
  }

  const [{ expected: expectedYear, actual: actualYear }] = yearMismatchFailures

  return [
    {
      type: 'templateYearMismatch',
      lines: [
        localise('summary-log:failure.TEMPLATE_YEAR_MISMATCH', { actualYear }),
        localise('summary-log:failure.TEMPLATE_YEAR_MISMATCH_ACTION', {
          expectedYear
        })
      ]
    }
  ]
}

const buildOtherIssueMessages = (otherFailures, localise, fallbackMessage) => {
  if (otherFailures.length === 0) {
    return []
  }

  return [
    ...new Set(
      otherFailures.map(({ errorCode, location }) => {
        const displayCode = getDisplayCodeFromErrorCode(
          errorCode,
          location?.header
        )
        return localise(`summary-log:failure.${displayCode}`, {
          defaultValue: fallbackMessage,
          maxSize: MAX_FILE_SIZE_MB
        })
      })
    )
  ]
}

const applyFallback = (combinedIssues, fallbackMessage) => {
  if (combinedIssues.length === 0) {
    return [fallbackMessage]
  }

  if (combinedIssues.length > 1) {
    return combinedIssues.filter((issue) => issue !== fallbackMessage)
  }

  return combinedIssues
}

/**
 * A failure is a located cell error when it pinpoints a specific spreadsheet
 * cell (sheet, table, row, column and header). Other failures are meta/file-
 * level and keep the existing category-message rendering.
 * @param {ValidationFailure} failure
 * @returns {failure is LocatedCellFailure}
 */
const isLocatedCellError = (failure) => {
  const location = failure?.location

  return Boolean(
    location?.sheet &&
    location?.table &&
    typeof location?.row === 'number' &&
    location?.column &&
    location?.header
  )
}

/**
 * @param {ValidationFailure} failure
 * @returns {boolean}
 */
const isSequentialRowRemoved = ({ errorCode }) =>
  errorCode === 'SEQUENTIAL_ROW_REMOVED'

/**
 * Sorts ROW_IDs numerically. They arrive as numeric strings (enforced by
 * rowIdSchema) and are unique only within a table.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
const compareRowId = (a, b) => Number(a) - Number(b)

/**
 * @param {string} header - Column header code (e.g. NET_WEIGHT)
 * @param {Localise} localise
 * @returns {string} Human label, e.g. "Net weight"
 */
const buildColumnLabel = (header, localise) =>
  localise(`summary-log:columnHeader.${header}`, { defaultValue: header })

/**
 * @param {string | number | boolean | null | undefined} actual - The value the operator entered
 * @param {Localise} localise
 * @returns {string}
 */
const formatCellValue = (actual, localise) => {
  if (actual === undefined || actual === null || actual === '') {
    return localise('summary-log:cellEmptyValue')
  }

  return String(actual)
}

const DAY_DATE_HEADERS = new Set([
  'DATE_LOAD_LEFT_SITE',
  'DATE_OF_EXPORT',
  'DATE_RECEIVED_BY_OSR',
  'DATE_RECEIVED_FOR_EXPORT',
  'DATE_RECEIVED_FOR_REPROCESSING',
  'DATE_THE_REFUSED_STOPPED_WASTE_REPATRIATED'
])

const MONTH_HEADERS = new Set([
  'MONTH_RECEIVED_FOR_EXPORT',
  'MONTH_RECEIVED_FOR_REPROCESSING'
])

/**
 * @param {unknown} value
 * @returns {value is RowId}
 */
const isRowId = (value) =>
  typeof value === 'string' && rowIdSchema.validate(value).error === undefined

/**
 * Matches the template's mmm-yy month cells. en-US, because en-GB abbreviates
 * September as "Sept" where Excel shows "Sep".
 * @param {string} calendarDate
 * @returns {string}
 */
const formatMonth = (calendarDate) => {
  const month = new Date(calendarDate).toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC'
  })
  return `${month}-${calendarDate.slice(2, 4)}`
}

/**
 * Shows a date or month cell as the template displays it, so the operator can
 * match it to their spreadsheet. Anything that is not a real calendar date is
 * shown as entered.
 * @param {string} header
 * @param {LocatedCellFailure['actual']} actual
 * @param {Localise} localise
 * @returns {string}
 */
const formatValueEntered = (header, actual, localise) => {
  if (isCalendarDate(actual)) {
    if (DAY_DATE_HEADERS.has(header)) {
      return formatDate(actual, { dayStyle: '2-digit', monthStyle: '2-digit' })
    }
    if (MONTH_HEADERS.has(header)) {
      return formatMonth(actual)
    }
  }

  return formatCellValue(actual, localise)
}

const EXPORTED_TAB_TABLES = new Set([
  'RECEIVED_LOADS_FOR_EXPORT',
  'LOADS_EXPORTED'
])

/**
 * @typedef {LocatedCellFailure & { actual: CalendarDate, expected: Year }} DateFailure
 * @typedef {DateFailure & { deadline: CalendarDate }} EarlierDateFailure
 * @typedef {LocatedCellFailure & { expected: Year }} PreviousYearLinkFailure
 * @typedef {PreviousYearLinkFailure & { previousYearRowId: RowId }} LinkedRowFailure
 * @typedef {LinkedRowFailure & { deadline: CalendarDate }} MissingDataFailure
 * @typedef {LinkedRowFailure & { alreadyLinkedRowId: RowId }} AlreadyLinkedFailure
 * @typedef {LinkedRowFailure & { affectedReport: PeriodRef }} RefusedOrStoppedFailure
 * @typedef {PreviousYearLinkFailure & { deadline: CalendarDate }} ValueDiffersFailure
 */

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is DateFailure}
 */
const isDateFailure = (failure) =>
  isYear(failure.expected) && isCalendarDate(failure.actual)

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is EarlierDateFailure}
 */
const isEarlierDateFailure = (failure) =>
  isDateFailure(failure) && isCalendarDate(failure.deadline)

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is PreviousYearLinkFailure}
 */
const isPreviousYearLinkFailure = (failure) => isYear(failure.expected)

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is LinkedRowFailure}
 */
const isLinkedRowFailure = (failure) =>
  isPreviousYearLinkFailure(failure) && isRowId(failure.previousYearRowId)

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is MissingDataFailure}
 */
const isMissingDataFailure = (failure) =>
  isLinkedRowFailure(failure) && isCalendarDate(failure.deadline)

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is AlreadyLinkedFailure}
 */
const isAlreadyLinkedFailure = (failure) =>
  isLinkedRowFailure(failure) && isRowId(failure.alreadyLinkedRowId)

const MAX_REPORTING_PERIOD = 12

const affectedReportSchema = Joi.object({
  year: Joi.number().integer().required(),
  cadence: Joi.string()
    .valid(...Object.values(CADENCE))
    .required(),
  period: Joi.number().integer().min(1).max(MAX_REPORTING_PERIOD).required()
}).required()

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is RefusedOrStoppedFailure}
 */
const isRefusedOrStoppedFailure = (failure) =>
  isLinkedRowFailure(failure) &&
  affectedReportSchema.validate(failure.affectedReport).error === undefined

/**
 * @param {LocatedCellFailure} failure
 * @returns {failure is ValueDiffersFailure}
 */
const isValueDiffersFailure = (failure) =>
  isPreviousYearLinkFailure(failure) && isCalendarDate(failure.deadline)

/**
 * @param {DateFailure} failure
 * @returns {string}
 */
const laterYearKey = ({ errorCode, location }) =>
  EXPORTED_TAB_TABLES.has(location.table) ? `${errorCode}_EXPORTED` : errorCode

/** @type {CellProblem} */
const laterYearProblem = (failure, localise) =>
  isDateFailure(failure)
    ? localise(`summary-log:cellReason.${laterYearKey(failure)}`, {
        loadYear: yearOf(failure.actual),
        year: failure.expected
      })
    : undefined

/** @type {CellProblem} */
const earlierYearProblem = (failure, localise) =>
  isEarlierDateFailure(failure)
    ? localise(`summary-log:cellReason.${failure.errorCode}`, {
        deadline: formatDateShort(failure.deadline),
        loadYear: yearOf(failure.actual),
        year: failure.expected
      })
    : undefined

/**
 * A Row ID cell can arrive as a number, as Excel stores it.
 * @param {unknown} value
 * @returns {RowId | undefined}
 */
const asRowId = (value) => {
  const rowId = typeof value === 'number' ? String(value) : value
  return isRowId(rowId) ? rowId : undefined
}

/**
 * @param {string} errorCode
 * @param {LedgerKind} kind
 */
const previousYearRowProblemKey = (errorCode, kind) =>
  errorCode === VALIDATION_CODE.PREVIOUS_YEAR_ROW_REPATRIATED &&
  kind === LEDGER_KINDS.REGISTERED_ONLY
    ? `${errorCode}_REGISTERED_ONLY`
    : errorCode

/** @type {CellProblem} */
const previousYearRowNotFoundProblem = (failure, localise) => {
  const previousYearRowId = asRowId(failure.actual)
  return isPreviousYearLinkFailure(failure) && previousYearRowId
    ? localise(`summary-log:cellReason.${failure.errorCode}`, {
        previousYear: failure.expected,
        previousYearRowId
      })
    : undefined
}

/** @type {CellProblem} */
const previousYearRowProblem = (failure, localise, { kind, year }) =>
  isLinkedRowFailure(failure)
    ? localise(
        `summary-log:cellReason.${previousYearRowProblemKey(failure.errorCode, kind)}`,
        {
          previousYear: failure.expected,
          previousYearRowId: failure.previousYearRowId,
          year
        }
      )
    : undefined

/** @type {CellProblem} */
const previousYearRowMissingDataProblem = (failure, localise, { year }) =>
  isMissingDataFailure(failure)
    ? localise(`summary-log:cellReason.${failure.errorCode}`, {
        deadline: formatDateShort(failure.deadline),
        previousYear: failure.expected,
        previousYearRowId: failure.previousYearRowId,
        year
      })
    : undefined

/** @type {CellProblem} */
const previousYearRowRefusedOrStoppedProblem = (failure, localise) =>
  isRefusedOrStoppedFailure(failure)
    ? localise(`summary-log:cellReason.${failure.errorCode}`, {
        affectedReport: formatPeriodLabel(
          failure.affectedReport,
          failure.affectedReport.cadence,
          localise
        ),
        previousYear: failure.expected,
        previousYearRowId: failure.previousYearRowId
      })
    : undefined

/** @type {CellProblem} */
const previousYearRowAlreadyLinkedProblem = (failure, localise, { year }) =>
  isAlreadyLinkedFailure(failure)
    ? localise(`summary-log:cellReason.${failure.errorCode}`, {
        alreadyLinkedRowId: failure.alreadyLinkedRowId,
        previousYear: failure.expected,
        previousYearRowId: failure.previousYearRowId,
        year
      })
    : undefined

/** @type {CellProblem} */
const previousYearRowValueDiffersProblem = (failure, localise) =>
  isValueDiffersFailure(failure)
    ? localise(`summary-log:cellReason.${failure.errorCode}`, {
        deadline: formatDateShort(failure.deadline),
        previousYear: failure.expected
      })
    : undefined

/**
 * Every cell error whose message has values to fill in; the rest show their
 * message as written.
 * @type {Readonly<Record<string, CellProblem>>}
 */
export const CELL_PROBLEMS = Object.freeze({
  [VALIDATION_CODE.DATE_AFTER_SUMMARY_LOG_YEAR]: laterYearProblem,
  [VALIDATION_CODE.DATE_BEFORE_SUMMARY_LOG_YEAR]: earlierYearProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_NOT_FOUND]: previousYearRowNotFoundProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_RECEIVED_BY_OSR]: previousYearRowProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_REPATRIATED]: previousYearRowProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_MISSING_DATA]:
    previousYearRowMissingDataProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_EXPORTED_WITHOUT_DATE]:
    previousYearRowMissingDataProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_MISSING_REFUSED_OR_STOPPED]:
    previousYearRowRefusedOrStoppedProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_VALUE_DIFFERS]:
    previousYearRowValueDiffersProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_REFUSED]: previousYearRowProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_REFUSED_CLOSED]: previousYearRowProblem,
  [VALIDATION_CODE.PREVIOUS_YEAR_ROW_ALREADY_LINKED]:
    previousYearRowAlreadyLinkedProblem
})

/**
 * @param {LocatedCellFailure} failure
 * @param {string} displayCode
 * @param {Localise} localise
 * @param {SummaryLogLedger} ledger
 * @returns {string}
 */
const buildProblem = (failure, displayCode, localise, ledger) => {
  const fallback = localise(`summary-log:cellReason.${displayCode}`, {
    defaultValue: localise('summary-log:cellReason.DATA_ENTRY_INVALID')
  })

  if (Object.hasOwn(CELL_PROBLEMS, failure.errorCode)) {
    return (
      CELL_PROBLEMS[failure.errorCode](failure, localise, ledger) ?? fallback
    )
  }

  return localise(`summary-log:cellReason.${failure.errorCode}`, {
    defaultValue: fallback
  })
}

/**
 * The previous year's row is blank in the cell's column, whatever the linked row holds.
 * @type {ReadonlySet<string>}
 */
const MISSING_DATA_CODES = new Set([
  VALIDATION_CODE.PREVIOUS_YEAR_ROW_MISSING_DATA,
  VALIDATION_CODE.PREVIOUS_YEAR_ROW_EXPORTED_WITHOUT_DATE
])

/**
 * @param {LocatedCellFailure} failure
 * @param {Localise} localise
 * @returns {string}
 */
const noDataEntered = (failure, localise) =>
  isMissingDataFailure(failure)
    ? localise('summary-log:cellNoDataEnteredInPreviousYear', {
        previousYear: failure.expected
      })
    : localise('summary-log:cellNoDataEntered')

/**
 * @param {LocatedCellFailure} failure
 * @param {Localise} localise
 * @param {SummaryLogLedger} ledger
 * @returns {CellErrorCell}
 */
const buildCellErrorCell = (failure, localise, ledger) => {
  const { location, errorCode, actual } = failure
  const displayCode = getDisplayCodeFromErrorCode(errorCode, location.header)

  return {
    columnLabel: buildColumnLabel(location.header, localise),
    cellRef: `${location.column}${location.row}`,
    value: MISSING_DATA_CODES.has(errorCode)
      ? noDataEntered(failure, localise)
      : formatValueEntered(location.header, actual, localise),
    problem: buildProblem(failure, displayCode, localise, ledger)
  }
}

/**
 * The operator-facing ROW_ID ("load number"). The backend always emits it for
 * located cell errors (a loads-table row is a load), enforced by rowIdSchema.
 * @param {LocatedCellFailure} failure
 * @returns {string}
 */
const rowIdOf = ({ location }) => location.rowId

/**
 * One record: a ROW_ID, its (sheet, table) section label and its failing cells
 * (the ROW_ID and section cells are rowspanned across them in the view).
 * @param {string} rowId
 * @param {string} section
 * @param {LocatedCellFailure[]} failures - This record's failures
 * @param {Localise} localise
 * @param {SummaryLogLedger} ledger
 * @returns {CellErrorRecord}
 */
const buildCellErrorRecord = (rowId, section, failures, localise, ledger) => ({
  rowId,
  section,
  cells: failures.map((failure) =>
    buildCellErrorCell(failure, localise, ledger)
  )
})

/**
 * One table's records: failures grouped by ROW_ID and sorted (numerically where
 * possible), each carrying the table's section label. ROW_IDs are unique only
 * within a (sheet, table).
 * @param {string} table
 * @param {LocatedCellFailure[]} failures - This table's failures
 * @param {string} sheet - Section label fallback when the table is unmapped
 * @param {Localise} localise
 * @param {SummaryLogLedger} ledger
 * @returns {CellErrorRecord[]}
 */
const buildTableRecords = (table, failures, sheet, localise, ledger) => {
  const section = localise(`summary-log:tableLabel.${table}`, {
    defaultValue: sheet
  })

  return [...Map.groupBy(failures, rowIdOf)]
    .map(([rowId, recordFailures]) =>
      buildCellErrorRecord(rowId, section, recordFailures, localise, ledger)
    )
    .toSorted((a, b) => compareRowId(a.rowId, b.rowId))
}

/**
 * Flattens located cell errors into a single ordered record list for the flat
 * table — grouped by sheet then table (preserving encounter order), records
 * sorted by ROW_ID within each table, each carrying its section label.
 * @param {LocatedCellFailure[]} locatedFailures
 * @param {Localise} localise
 * @param {SummaryLogLedger} ledger
 * @returns {CellErrorRecord[]}
 */
const buildCellErrorRecords = (locatedFailures, localise, ledger) =>
  [...Map.groupBy(locatedFailures, ({ location }) => location.sheet)].flatMap(
    ([sheet, sheetFailures]) =>
      [...Map.groupBy(sheetFailures, ({ location }) => location.table)].flatMap(
        ([table, tableFailures]) =>
          buildTableRecords(table, tableFailures, sheet, localise, ledger)
      )
  )

/**
 * Builds the validation-failures view model: the flat located-cell-error
 * records (sliced to the display cap), the remaining meta/file-level issue
 * messages, and the count/cap-aware description lines.
 * @param {Localise} localise
 * @param {ValidationResponse | undefined} validation
 * @param {SummaryLogLedger} ledger - The summary log's year and ledger
 * @returns {{
 *   errorRecords: CellErrorRecord[],
 *   issues: Array<string | object>,
 *   description1: string,
 *   description2: string
 * }}
 */
export const buildValidationFailuresViewModel = (
  localise,
  validation,
  ledger
) => {
  const failures = validation?.failures ?? []

  const fallbackMessage = localise(
    `summary-log:failure.${TECHNICAL_ERROR_DISPLAY_CODE}`
  )

  const [locatedFailures, nonLocatedFailures] = partition(
    failures,
    isLocatedCellError
  )

  const [rowRemovedFailures, nonRowRemovedFailures] = partition(
    nonLocatedFailures,
    isSequentialRowRemoved
  )

  const [yearMismatchFailures, otherFailures] = partition(
    nonRowRemovedFailures,
    isTemplateYearMismatch
  )

  const combinedIssues = [
    ...buildRowRemovedIssue(rowRemovedFailures, localise),
    ...buildTemplateYearMismatchIssue(yearMismatchFailures, localise),
    ...buildOtherIssueMessages(otherFailures, localise, fallbackMessage)
  ]

  const issues =
    locatedFailures.length > 0
      ? combinedIssues
      : applyFallback(combinedIssues, fallbackMessage)

  const issueCount = locatedFailures.length + issues.length

  // counts.fatal is the true pre-cap total (the backend caps the returned
  // failures array); fall back to the rendered count when it is absent (e.g.
  // file-level rejections, which never approach the cap).
  const totalErrors = validation?.counts?.fatal ?? issueCount
  const capped = totalErrors > VALIDATION_ISSUE_DISPLAY_CAP

  // Display only the first N located errors; the message names the true total.
  const errorRecords = buildCellErrorRecords(
    locatedFailures.slice(0, VALIDATION_ISSUE_DISPLAY_CAP),
    localise,
    ledger
  )

  const description1 = capped
    ? localise('summary-log:validationFailuresDescription1Capped', {
        total: totalErrors,
        cap: VALIDATION_ISSUE_DISPLAY_CAP
      })
    : localise('summary-log:validationFailuresDescription1', {
        count: totalErrors
      })

  const description2 = localise('summary-log:validationFailuresDescription2', {
    count: totalErrors
  })

  return { errorRecords, issues, description1, description2 }
}
