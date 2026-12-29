import { formatTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { CLASSIFICATION_REASON } from '#domain/summary-logs/classification-reason.js'
import { MAX_ROWS_PER_BUCKET } from '#domain/summary-logs/loads-schema.js'
import {
  isExporterType,
  isRegisteredOnlyProcessingType
} from '#domain/summary-logs/meta-fields.js'
import { WASTE_RECORD_TYPE } from '#domain/waste-records/model.js'
import { requiresResubmission } from './closed-period-changes.js'
import { buildColumnLabel } from './validation-failures-view-model.js'

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { ProcessingType } from '#domain/summary-logs/meta-fields.js'
 * @import { WasteRecordType } from '#domain/waste-records/model.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import {
 *   AffectedLaterYearRows,
 *   BalanceAffectingBucket,
 *   BalanceAffectingViewModel,
 *   ChangeViewModel,
 *   LoadRow,
 *   LoadRowViewModel,
 *   LoadSectionViewModel,
 *   LoadsByReportingPeriod,
 *   Localise,
 *   PeriodStatus,
 *   PeriodStatusByChange,
 *   PeriodViewModel,
 *   PreviousYearCorrectionsAfterDeadline,
 *   RowId
 * } from './types.js'
 */

const CHECK_VIEW_NAME = 'summary-log/check'

const ZERO_TONNAGE = formatTonnage(0)

/**
 * Order sections are listed in, following the summary log's flow rather than
 * the WASTE_RECORD_TYPE enum's alphabetical order.
 * @type {WasteRecordType[]}
 */
const SECTION_ORDER = [
  WASTE_RECORD_TYPE.RECEIVED,
  WASTE_RECORD_TYPE.PROCESSED,
  WASTE_RECORD_TYPE.EXPORTED,
  WASTE_RECORD_TYPE.SENT_ON
]

/**
 * Exclusion codes that resolve to a fixed reason string (PRN_ISSUED varies).
 * @type {ReadonlySet<string>}
 */
const FIXED_REASON_CODES = new Set([
  CLASSIFICATION_REASON.MISSING_REQUIRED_FIELD,
  CLASSIFICATION_REASON.PRODUCT_WEIGHT_NOT_ADDED,
  CLASSIFICATION_REASON.ORS_NOT_APPROVED,
  CLASSIFICATION_REASON.ORS_NOT_FOUND,
  CLASSIFICATION_REASON.WASTE_REFUSED,
  CLASSIFICATION_REASON.WASTE_STOPPED,
  CLASSIFICATION_REASON.OUTSIDE_ACCREDITATION_PERIOD
])

/**
 * Locale key under check.reason for one exclusion code, or null when the
 * code has no mapping (the caller then falls back to the raw code rather than
 * a translation).
 * @param {string} code
 * @param {ProcessingType} processingType
 * @returns {string | null}
 */
const reasonKey = (code, processingType) => {
  if (code === CLASSIFICATION_REASON.PRN_ISSUED) {
    return isExporterType(processingType) ? 'PERN_ISSUED' : 'PRN_ISSUED'
  }
  return FIXED_REASON_CODES.has(code) ? code : null
}

/**
 * Code carried by rows whose whole template section never contributes to the
 * waste balance (e.g. Processed on a reprocessor input). It is a section-level
 * fact, not a per-row data problem, so it is surfaced once per section rather
 * than on each row.
 */
const NON_CONTRIBUTING_CODE =
  CLASSIFICATION_REASON.TEMPLATE_SECTION_DOES_NOT_CONTRIBUTE_TO_WASTE_BALANCE

/**
 * Joins the load's distinct exclusion reasons into one display string, or null
 * when it carries none (an included load). The by-design non-contributing code
 * is dropped here: it is a section-level concept surfaced separately, never a
 * per-row reason. A code we have no translation for falls back to the raw
 * backend const rather than being dropped, so a new backend reason still
 * surfaces something to the operator.
 * @param {string[]} exclusionReasons
 * @param {ProcessingType} processingType
 * @param {Localise} localise
 * @returns {string | null}
 */
const resolveReasonText = (exclusionReasons, processingType, localise) => {
  const texts = exclusionReasons
    .filter((code) => code !== NON_CONTRIBUTING_CODE)
    .map((code) => {
      const key = reasonKey(code, processingType)
      return key === null ? code : localise(`summary-log:check.reason.${key}`)
    })
  return texts.length > 0 ? texts.join(', ') : null
}

/**
 * True when every row in a section is by-design excluded and nothing else: the
 * non-contributing code is each row's sole reason. The backend emits that code
 * alone for a by-design sheet (it never also validates fields), so a row that
 * carries the code alongside a real reason breaks that invariant; we treat the
 * worksheet as contributing so its data problem still surfaces under the
 * cautionary heading rather than the neutral "never counts" one.
 * @param {LoadRow[]} sectionRows
 * @returns {boolean}
 */
const isNonContributingSection = (sectionRows) =>
  sectionRows.every(
    (row) =>
      row.exclusionReasons.length === 1 &&
      row.exclusionReasons[0] === NON_CONTRIBUTING_CODE
  )

/**
 * @typedef {Map<string, { laterYearRowId: RowId, laterYear: Year }>} LaterYearLinks
 * @typedef {Map<string, { previousYearRowId: RowId, previousYear: Year, fields: { field: string }[] }>} CorrectionsAfterDeadline
 * @typedef {{
 *   processingType: ProcessingType,
 *   localise: Localise,
 *   laterYearLinks: LaterYearLinks,
 *   correctionsAfterDeadline: CorrectionsAfterDeadline,
 *   year: Year
 * }} CheckContext
 */

/**
 * @param {WasteRecordType} wasteRecordType
 * @param {RowId} rowId
 */
const linkKey = (wasteRecordType, rowId) => `${wasteRecordType}:${rowId}`

/**
 * @param {AffectedLaterYearRows | undefined} affectedLaterYearRows
 * @returns {LaterYearLinks}
 */
const toLaterYearLinks = (affectedLaterYearRows) => {
  if (affectedLaterYearRows === undefined) {
    return new Map()
  }
  const { year, rows } = affectedLaterYearRows
  return new Map(
    rows.map((row) => [
      linkKey(row.wasteRecordType, row.link.rowId),
      { laterYearRowId: row.rowId, laterYear: year }
    ])
  )
}

/**
 * @param {LoadRow} row
 * @param {CheckContext} ctx
 * @returns {string | null}
 */
const linkedLaterYearRowText = (
  { wasteRecordType, rowId },
  { processingType, localise, laterYearLinks }
) => {
  const link = laterYearLinks.get(linkKey(wasteRecordType, rowId))
  if (link === undefined) {
    return null
  }
  return isRegisteredOnlyProcessingType(processingType)
    ? localise('summary-log:check.linkedLaterYearRowRegisteredOnly', link)
    : localise('summary-log:check.linkedLaterYearRow', link)
}

/**
 * @param {PreviousYearCorrectionsAfterDeadline | undefined} previousYearCorrectionsAfterDeadline
 * @returns {CorrectionsAfterDeadline}
 */
const toCorrectionsAfterDeadline = (previousYearCorrectionsAfterDeadline) => {
  if (previousYearCorrectionsAfterDeadline === undefined) {
    return new Map()
  }
  const { previousYear, rows } = previousYearCorrectionsAfterDeadline
  return new Map(
    rows.map((row) => [
      linkKey(row.wasteRecordType, row.rowId),
      {
        previousYearRowId: row.previousYearRowId,
        previousYear,
        fields: row.fields
      }
    ])
  )
}

/**
 * A row left out of the waste balance shows only why (its exclusion reason).
 * @param {LoadRow} row
 * @param {CheckContext} ctx
 * @returns {string | null}
 */
const correctionAfterDeadlineText = (
  { wasteRecordType, rowId, exclusionReasons },
  { localise, correctionsAfterDeadline, year }
) => {
  const correction = correctionsAfterDeadline.get(
    linkKey(wasteRecordType, rowId)
  )
  if (correction === undefined || exclusionReasons.length > 0) {
    return null
  }
  return correction.fields
    .map(({ field }) =>
      localise('summary-log:check.previousYearCorrectionAfterDeadline', {
        column: buildColumnLabel(field, localise),
        previousYearRowId: correction.previousYearRowId,
        previousYear: correction.previousYear,
        year
      })
    )
    .join(' ')
}

/**
 * Projects one backend row into a view row: the row id and (only where the
 * design surfaces it) the exclusion reason text, followed by any linked
 * later-year row message. The worksheet (tab) name is
 * carried by the enclosing section, not the row.
 * @param {LoadRow} row
 * @param {CheckContext} ctx
 * @param {boolean} includeReason
 * @returns {LoadRowViewModel}
 */
const mapLoadRow = (row, ctx, includeReason) => {
  const texts = [
    includeReason
      ? resolveReasonText(
          row.exclusionReasons,
          ctx.processingType,
          ctx.localise
        )
      : null,
    correctionAfterDeadlineText(row, ctx),
    linkedLaterYearRowText(row, ctx)
  ].filter((text) => text !== null)

  return {
    rowId: row.rowId,
    rowText:
      texts.length > 0
        ? texts.reduce(
            (text, next) => `${text}${text.endsWith('.') ? ' ' : '. '}${next}`
          )
        : null
  }
}

/**
 * Localised worksheet (tab) name for a waste record type, used as the section
 * label grouping the rows that belong to that tab.
 * @param {WasteRecordType} wasteRecordType
 * @param {{ processingType: ProcessingType, localise: Localise }} ctx
 * @returns {string}
 */
const sectionLabel = (wasteRecordType, { processingType, localise }) =>
  localise(`summary-log:check.worksheet.${processingType}.${wasteRecordType}`)

/**
 * Groups a bucket's rows into sections by waste record type, in the canonical
 * summary-log flow order (SECTION_ORDER). Empty sections are dropped, so only
 * sections that carry rows are labelled. Buckets always carry a rows array from
 * the backend, but tolerate its absence (older fixtures) by treating it as empty.
 * @param {LoadRow[] | undefined} rows
 * @param {CheckContext} ctx
 * @param {boolean} includeReason
 * @returns {LoadSectionViewModel[]}
 */
const groupRowsIntoSections = (rows, ctx, includeReason) => {
  // Only accredited types carry a waste balance, so the "never counts" line is
  // meaningful only there; registered-only pages just list rows (the code is
  // already dropped from their per-row text).
  const isAccredited = !isRegisteredOnlyProcessingType(ctx.processingType)
  return SECTION_ORDER.map((wasteRecordType) => {
    const sectionRows = (rows ?? []).filter(
      (row) => row.wasteRecordType === wasteRecordType
    )
    if (sectionRows.length === 0) {
      return null
    }
    const sectionName = sectionLabel(wasteRecordType, ctx)
    if (isAccredited && isNonContributingSection(sectionRows)) {
      // A by-design worksheet lists its rows under the neutral "never counts"
      // heading; the by-design code is dropped from per-row text.
      return {
        sectionName,
        nonContributing: true,
        rows: sectionRows.map((row) => mapLoadRow(row, ctx, includeReason))
      }
    }
    return {
      sectionName,
      rows: sectionRows.map((row) => mapLoadRow(row, ctx, includeReason))
    }
  }).filter((section) => section !== null)
}

/**
 * Splits a balance-affecting bucket's rows into the two sub-groups the adjusted
 * accordion renders, by the direction each row moved the balance: loads that
 * added to it and loads that reduced it. Only the reduced sub-group shows a
 * per-row reason (an exclusion such as a PRN being issued or data going missing,
 * or nothing when the row is simply a downward correction). A reason is
 * suppressed in the added group: an excluded row is zeroed by the backend, so a
 * reason-carrying row's leg is -oldAmount and can only reduce, never add (see
 * period-status.js in epr-backend), but we suppress rather than trust that, so a
 * stray exclusion reason can never be shown under an "added to your balance"
 * heading.
 * The backend rounds each leg to 2dp and sends every zero-delta leg to
 * nonBalanceAffecting, so a row reaching here has a non-zero delta; the >= 0
 * boundary folds any unexpected zero into "added" rather than dropping it.
 * @param {BalanceAffectingBucket} bucket
 * @param {CheckContext} ctx
 * @returns {BalanceAffectingViewModel}
 */
const splitBalanceAffecting = (bucket, ctx) => {
  const rows = bucket.rows ?? []
  const added = rows.filter((row) => row.tonnageDelta >= 0)
  const reduced = rows.filter((row) => row.tonnageDelta < 0)
  const corrected = rows.filter(
    (row) => correctionAfterDeadlineText(row, ctx) !== null
  )
  // The backend sends only the first rows of a bucket, so a corrected row may be among those not sent
  const mayHideCorrections =
    bucket.count >= MAX_ROWS_PER_BUCKET && ctx.correctionsAfterDeadline.size > 0

  return {
    count: bucket.count,
    added: {
      count: added.length,
      sections: groupRowsIntoSections(added, ctx, false)
    },
    reduced: {
      count: reduced.length,
      sections: groupRowsIntoSections(reduced, ctx, true)
    },
    corrected: mayHideCorrections
      ? { count: bucket.count, otherCount: 0, sections: [] }
      : {
          count: corrected.length,
          otherCount: bucket.count - corrected.length,
          sections: groupRowsIntoSections(corrected, ctx, false)
        }
  }
}

/**
 * Builds the view model for a single change type (added or adjusted). Tonnage
 * comes solely from the balance-affecting bucket; non-balance-affecting loads
 * do not move the waste balance, so they contribute count only. Returns null
 * when the total count is zero so the template can hide the section.
 * @param {PeriodStatusByChange} change
 * @param {CheckContext} ctx
 * @param {keyof PeriodStatus} changeKind
 * @returns {ChangeViewModel | null}
 */
const buildChangeViewModel = (change, ctx, changeKind) => {
  const { balanceAffecting, nonBalanceAffecting } = change
  const count = balanceAffecting.count + nonBalanceAffecting.count

  if (count === 0) {
    return null
  }

  const rawDelta = balanceAffecting.tonnageDelta
  const absoluteTonnage = formatTonnage(Math.abs(rawDelta))

  return {
    count,
    absoluteTonnage,
    addsToBalance: rawDelta >= 0,
    hasTonnageDelta: absoluteTonnage !== ZERO_TONNAGE,
    balanceAffecting: splitBalanceAffecting(balanceAffecting, ctx),
    nonBalanceAffecting: {
      count: nonBalanceAffecting.count,
      sections: groupRowsIntoSections(
        nonBalanceAffecting.rows,
        ctx,
        changeKind === 'added'
      )
    }
  }
}

/**
 * Net tonnage a period contributes to the waste balance. Only balance-affecting
 * loads move the balance; non-balance-affecting loads carry no tonnage.
 * @param {PeriodStatus} period
 * @returns {number}
 */
const periodBalanceDelta = (period) =>
  period.added.balanceAffecting.tonnageDelta +
  period.adjusted.balanceAffecting.tonnageDelta

/**
 * Builds the projected waste balance panel view model (accredited only). Hidden
 * only when the balance is unavailable. When the net delta rounds to zero the
 * panel still shows, flagged `unchanged` so the template reads "will still be".
 * @param {boolean} isAccredited
 * @param {number | undefined} wasteBalance - Current available waste balance
 * @param {LoadsByReportingPeriod} loadsByReportingPeriod
 * @returns {{ current: string, projected: string, unchanged: boolean } | null}
 */
const buildWasteBalanceProjection = (
  isAccredited,
  wasteBalance,
  loadsByReportingPeriod
) => {
  if (!isAccredited || wasteBalance === undefined) {
    return null
  }

  const netDelta =
    periodBalanceDelta(loadsByReportingPeriod.openPeriodLoads) +
    periodBalanceDelta(loadsByReportingPeriod.closedPeriodLoads)

  // Compare on the rounded (2dp) value rather than === 0: the delta is a sum of
  // up to four floats, so exact cancellation can leave a sub-penny residue, and
  // a real delta below half a penny rounds away to nothing visible anyway.
  const unchanged = formatTonnage(netDelta) === ZERO_TONNAGE

  return {
    current: formatTonnage(wasteBalance),
    projected: formatTonnage(wasteBalance + netDelta),
    unchanged
  }
}

/**
 * Builds the view model for a single period (open or closed). Returns null when
 * both change types are empty so the template hides the whole period.
 * @param {PeriodStatus} period
 * @param {CheckContext} ctx
 * @returns {PeriodViewModel | null}
 */
const buildPeriodViewModel = (period, ctx) => {
  const added = buildChangeViewModel(period.added, ctx, 'added')
  const adjusted = buildChangeViewModel(period.adjusted, ctx, 'adjusted')

  if (added === null && adjusted === null) {
    return null
  }

  return { added, adjusted }
}

/**
 * Renders the summary log check page. Accredited processing types show
 * waste balance language; registered-only types show totals only. When every
 * bucket is empty the template renders the four-section empty state.
 *
 * A validated summary log is always paired with loadsByReportingPeriod by the
 * backend; if that invariant breaks we throw rather than rendering a misleading
 * empty page.
 * @param {ResponseToolkit} h - Hapi response toolkit
 * @param {(key: string, params?: object) => string} localise - i18n localisation function
 * @param {{
 *   affectedLaterYearRows?: AffectedLaterYearRows,
 *   loadsByReportingPeriod?: LoadsByReportingPeriod,
 *   previousYearCorrectionsAfterDeadline?: PreviousYearCorrectionsAfterDeadline,
 *   processingType: ProcessingType,
 *   organisationPath: string,
 *   registrationPath: string,
 *   summaryLogId: string,
 *   uploadPath: string,
 *   wasteBalance?: number,
 *   year: Year
 * }} context - View context
 * @returns {ResponseObject} Hapi view response
 */
export const renderCheckView = (
  h,
  localise,
  {
    affectedLaterYearRows,
    loadsByReportingPeriod,
    previousYearCorrectionsAfterDeadline,
    processingType,
    organisationPath,
    registrationPath,
    summaryLogId,
    uploadPath,
    wasteBalance,
    year
  }
) => {
  if (loadsByReportingPeriod === undefined) {
    throw new Error('Expected loadsByReportingPeriod for validated summary log')
  }

  const isAccredited = !isRegisteredOnlyProcessingType(processingType)

  /** @type {CheckContext} */
  const ctx = {
    processingType,
    localise,
    laterYearLinks: toLaterYearLinks(affectedLaterYearRows),
    correctionsAfterDeadline: toCorrectionsAfterDeadline(
      previousYearCorrectionsAfterDeadline
    ),
    year
  }
  const open = buildPeriodViewModel(loadsByReportingPeriod.openPeriodLoads, ctx)
  const closed = buildPeriodViewModel(
    loadsByReportingPeriod.closedPeriodLoads,
    ctx
  )

  const heading = localise('summary-log:check.pageHeading', { year })

  return h.view(CHECK_VIEW_NAME, {
    pageTitle: heading,
    heading,
    organisationPath,
    registrationPath,
    summaryLogId,
    uploadPath,
    isAccredited,
    maxRowsPerBucket: MAX_ROWS_PER_BUCKET,
    periodSections: { open, closed },
    isEmpty: open === null && closed === null,
    showClosedPeriodImportant: requiresResubmission(loadsByReportingPeriod),
    wasteBalanceProjection: buildWasteBalanceProjection(
      isAccredited,
      wasteBalance,
      loadsByReportingPeriod
    )
  })
}
