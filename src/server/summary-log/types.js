/**
 * @import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
 * @import { ProcessingType } from '#domain/summary-logs/meta-fields.js'
 * @import { WasteRecordType } from '#domain/waste-records/model.js'
 * @import { AccreditationNumber } from '#server/common/helpers/accreditation-number.js'
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { RegistrationNumber } from '#server/common/helpers/registration-number.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { CadenceValue } from '#server/reports/constants.js'
 */

/**
 * @typedef {{
 *   included: LoadRows,
 *   excluded: LoadRows,
 *   total: number
 * }} LoadCategoryViewModel
 */

/**
 * Full location of a validation failure within the uploaded spreadsheet.
 * `rowId` is the operator-facing ROW_ID ("load number"); `row` is the raw
 * spreadsheet row number; `column` is the Excel column letter.
 * @typedef {{
 *   sheet?: string,
 *   table?: string,
 *   row?: number,
 *   rowId?: string,
 *   column?: string,
 *   header?: string,
 *   field?: string
 * }} CellLocation
 */

/**
 * @typedef {{
 *   errorCode: string,
 *   code?: string,
 *   location?: CellLocation,
 *   actual?: unknown,
 *   expected?: unknown,
 *   deadline?: string,
 *   previousYear?: unknown,
 *   previousYearRowId?: string,
 *   alreadyLinkedRowId?: string,
 *   affectedReport?: PeriodRef
 * }} ValidationFailure
 */

/**
 * Validation issue counts by severity, computed pre-cap on the backend.
 * @typedef {{
 *   fatal: number,
 *   error: number,
 *   warning: number,
 *   total: number
 * }} ValidationIssueCounts
 */

/**
 * @typedef {{
 *   failures: ValidationFailure[],
 *   counts: ValidationIssueCounts
 * }} ValidationResponse
 */

/**
 * A validation failure that pinpoints a specific spreadsheet cell. Narrowed
 * from {@link ValidationFailure} by the isLocatedCellError type guard, so the
 * location dimensions used for rendering are guaranteed present.
 * @typedef {{
 *   errorCode: string,
 *   actual?: string | number | boolean | null,
 *   expected?: unknown,
 *   deadline?: string,
 *   previousYear?: unknown,
 *   previousYearRowId?: string,
 *   alreadyLinkedRowId?: string,
 *   affectedReport?: PeriodRef,
 *   location: {
 *     sheet: string,
 *     table: string,
 *     row: number,
 *     column: string,
 *     header: string,
 *     rowId: string
 *   }
 * }} LocatedCellFailure
 */

/**
 * A single failing cell within a record (one table row, minus the ROW_ID which
 * is rowspanned across the record's cells).
 * @typedef {{
 *   columnLabel: string,
 *   cellRef: string,
 *   value: string,
 *   problem: string
 * }} CellErrorCell
 */

/**
 * One record (ROW_ID) and its failing cells, rendered as a row group in the
 * single flat error table. The ROW_ID and section cells are rowspanned across
 * the record's cells. `section` is the (sheet, table) label.
 * @typedef {{
 *   rowId: string,
 *   section: string,
 *   cells: CellErrorCell[]
 * }} CellErrorRecord
 */

/**
 * i18next translation function (Hapi `request.t`).
 * @typedef {(key: string, params?: object) => string} Localise
 */

/**
 * Row identifier. Numeric in the sheet, but the backend coerces it to a string
 * on the wire (response.schema.js), so treat it as an opaque id, not a number.
 * @typedef {string} RowId
 */

/**
 * @typedef {{
 *   count: number,
 *   rowIds: RowId[]
 * }} LoadRows
 */

/**
 * @typedef {{
 *   added: LoadCategoryViewModel,
 *   adjusted: LoadCategoryViewModel
 * }} LoadsViewModel
 */

/**
 * @typedef {{
 *   valid: LoadRows,
 *   invalid: LoadRows,
 *   included: LoadRows,
 *   excluded: LoadRows
 * }} RawLoadCategory
 */

/**
 * @typedef {{
 *   added: RawLoadCategory,
 *   adjusted: RawLoadCategory
 *   unchanged: RawLoadCategory,
 * }} RawLoads
 */

/**
 * @typedef {{
 *   headingKey: string,
 *   sectionReference: string,
 *   added: { count: number, rowIds: RowId[] },
 *   adjusted: { count: number, rowIds: RowId[] }
 * }} RegisteredOnlyLoadsSectionViewModel
 */

/**
 * One listed load from a bucket: its identity, the distinct exclusion reason
 * codes (empty for an included load) and the signed tonnage this leg
 * contributed to the period balance (0 for a non-balance-affecting load).
 * @typedef {{
 *   rowId: RowId,
 *   wasteRecordType: WasteRecordType,
 *   exclusionReasons: string[],
 *   tonnageDelta: number
 * }} LoadRow
 */

/**
 * A load projected for display: the row id and any text shown after it (null
 * when there is none). The worksheet (tab) name lives on the enclosing
 * {@link LoadSectionViewModel}, not the row.
 * @typedef {{
 *   rowId: RowId,
 *   rowText: string | null
 * }} LoadRowViewModel
 */

/**
 * A group of load rows sharing one worksheet (tab), rendered as a labelled
 * section in a load list. Sections are emitted in the summary-log flow order
 * and only when they carry rows. When `nonContributing` is set the whole tab is
 * by-design excluded from the waste balance: its rows list under the neutral
 * "never count" heading.
 * @typedef {{
 *   sectionName: string,
 *   nonContributing?: boolean,
 *   rows: LoadRowViewModel[]
 * }} LoadSectionViewModel
 */

/**
 * Balance-affecting bucket within a reporting-period change type. Carries the
 * tonnage that moves the waste balance; tonnageDelta can be negative
 * (adjustments reducing tonnage). The backend always sends a (capped) rows
 * array; the frontend schema keeps rows optional so response validation never
 * strips the row identity the check page renders, and the consumption boundary
 * defends against its absence (rows ?? []).
 * @typedef {{ count: number, tonnageDelta: number, rows?: LoadRow[] }} BalanceAffectingBucket
 */

/**
 * View model for a balance-affecting bucket. The adjusted accordion splits its
 * rows by the direction each moved the balance: loads that added to it and loads
 * that reduced it. Only the reduced sub-group carries per-row reasons (its
 * exclusion reason, or bare for a plain downward correction); the added group
 * lists rows by id, reasons suppressed (see splitBalanceAffecting).
 * @typedef {{
 *   count: number,
 *   added: { count: number, sections: LoadSectionViewModel[] },
 *   reduced: { count: number, sections: LoadSectionViewModel[] },
 *   corrected: { count: number, otherCount: number, sections: LoadSectionViewModel[] }
 * }} BalanceAffectingViewModel
 */

/**
 * Non-balance-affecting bucket. These loads do not move the waste balance, so
 * the backend sends count and rows only (no tonnage). Rows is optional for the
 * same trust-boundary reason as {@link BalanceAffectingBucket}.
 * @typedef {{ count: number, rows?: LoadRow[] }} NonBalanceAffectingBucket
 */

/**
 * @typedef {{
 *   balanceAffecting: BalanceAffectingBucket,
 *   nonBalanceAffecting: NonBalanceAffectingBucket
 * }} PeriodStatusByChange
 */

/**
 * @typedef {{
 *   added: PeriodStatusByChange,
 *   adjusted: PeriodStatusByChange
 * }} PeriodStatus
 */

/**
 * loadsByReportingPeriod payload from the backend. Required on the response
 * when status is VALIDATED, otherwise absent. periodsRequiringResubmission
 * lists only the closed periods whose reported figures changed (empty when
 * none) and drives the resubmission messaging; closedPeriodLoads still carries
 * the display data (counts, tonnages, row detail).
 * @typedef {{ year: Year, cadence: CadenceValue, period: number }} PeriodRef
 * @typedef {{
 *   openPeriodLoads: PeriodStatus,
 *   closedPeriodLoads: PeriodStatus,
 *   periodsRequiringResubmission?: PeriodRef[]
 * }} LoadsByReportingPeriod
 */

/**
 * A later-year row (rowId) linked to a row this upload changes (link.rowId).
 * @typedef {{
 *   wasteRecordType: WasteRecordType,
 *   rowId: RowId,
 *   link: { rowId: RowId }
 * }} AffectedLaterYearRow
 * @typedef {{
 *   year: Year,
 *   count: number,
 *   rows: AffectedLaterYearRow[]
 * }} AffectedLaterYearRows
 */

/**
 * A row in this upload (rowId) that gives a previous-year row
 * (previousYearRowId) differently after that year's correction deadline, with
 * each column it corrects.
 * @typedef {{
 *   wasteRecordType: WasteRecordType,
 *   rowId: RowId,
 *   previousYearRowId: RowId,
 *   fields: { field: string }[]
 * }} PreviousYearCorrectedRow
 * @typedef {{
 *   previousYear: Year,
 *   count: number,
 *   rows: PreviousYearCorrectedRow[]
 * }} PreviousYearCorrectionsAfterDeadline
 */

/**
 * View model for one change type (added or adjusted) within a period. Null when
 * the total count is zero so the template hides the section.
 * @typedef {{
 *   count: number,
 *   absoluteTonnage: string,
 *   addsToBalance: boolean,
 *   hasTonnageDelta: boolean,
 *   balanceAffecting: BalanceAffectingViewModel,
 *   nonBalanceAffecting: { count: number, sections: LoadSectionViewModel[] }
 * }} ChangeViewModel
 */

/**
 * View model for one period (open or closed). Null when both change types are
 * null so the template hides the whole period.
 * @typedef {{
 *   added: ChangeViewModel | null,
 *   adjusted: ChangeViewModel | null
 * }} PeriodViewModel
 */

/**
 * The ledger a summary log was uploaded to, fixed for its whole life. Absent
 * for logs stored before the backend stamped it.
 * @typedef {{ kind: typeof LEDGER_KINDS.ACCREDITED, accreditationNumber: string } | { kind: typeof LEDGER_KINDS.REGISTERED_ONLY }} LedgerAccreditation
 */

/**
 * @typedef {{
 *   accreditationNumber?: AccreditationNumber,
 *   affectedLaterYearRows?: AffectedLaterYearRows,
 *   ledgerAccreditation?: LedgerAccreditation,
 *   loads?: RawLoads,
 *   previousYearCorrectionsAfterDeadline?: PreviousYearCorrectionsAfterDeadline,
 *   loadsByReportingPeriod?: LoadsByReportingPeriod,
 *   processingType?: ProcessingType
 *   status: string,
 *   validation?: ValidationResponse,
 *   year: Year,
 * }} StoredSummaryLog
 */

/**
 * What the backend serves for a summary log it has not stored yet.
 * @typedef {{ status: 'preprocessing' }} SummaryLogPlaceholder
 */

/**
 * @typedef {StoredSummaryLog | SummaryLogPlaceholder} SummaryLogStatusResponse
 */

/**
 * @typedef {{ status: 'submitting' }} SummaryLogSubmitResponse
 */

/**
 * Route params for summary-log controllers.
 * @typedef {{
 *   organisationNumber: OrganisationNumber,
 *   registrationNumber: RegistrationNumber,
 *   summaryLogId: string
 * }} SummaryLogParams
 */

/**
 * Session data persisted under `sessionNames.summaryLogs`. `freshDataMap`
 * holds status responses written by submitSummaryLogController that
 * summaryLogUploadProgressController reads on the next request to bridge
 * backend replication lag. `yearBySummaryLogId` holds the year each upload
 * was started for, as the submit address names no year.
 * @typedef {{
 *   freshDataMap?: Record<string, SummaryLogSubmitResponse>,
 *   yearBySummaryLogId?: Partial<Record<string, Year>>
 * }} SummaryLogsSession
 */

export {} // NOSONAR: javascript:S7787 - Required to make this file a module for JSDoc @import
