import Joi from 'joi'

import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { WASTE_RECORD_TYPE } from '#domain/waste-records/model.js'
import { summaryLogStatuses } from '#server/common/constants/statuses.js'
import { CADENCE } from '#server/reports/constants.js'

const nonNegativeInteger = Joi.number().integer().min(0).required()

export const rowIdSchema = Joi.string().pattern(/^\d+$/, 'numeric')

export const loadCategorySchema = Joi.object({
  count: nonNegativeInteger,
  rowIds: Joi.array().items(rowIdSchema).required()
})

const periodRefSchema = Joi.object({
  year: Joi.number().integer().required(),
  cadence: Joi.string()
    .valid(...Object.values(CADENCE))
    .required(),
  period: Joi.number().integer().required()
})

const validationFailureSchema = Joi.object({
  location: Joi.object({
    rowId: rowIdSchema
  }).unknown(true),
  previousYearRowId: rowIdSchema,
  alreadyLinkedRowId: rowIdSchema,
  affectedReport: periodRefSchema
}).unknown(true)

export const loadValiditySchema = Joi.object({
  valid: loadCategorySchema.required(),
  invalid: loadCategorySchema.required(),
  included: loadCategorySchema.required(),
  excluded: loadCategorySchema.required()
})

export const loadsSchema = Joi.object({
  added: loadValiditySchema.required(),
  unchanged: loadValiditySchema.required(),
  adjusted: loadValiditySchema.required()
})

// One listed load within a bucket, mirroring the backend's rowDetailSchema.
// Kept optional on the buckets so validation never strips the row identity the
// check page renders, while tolerating a backend that omits it.
const rowDetailSchema = Joi.object({
  rowId: Joi.string().required(),
  wasteRecordType: Joi.string()
    .valid(...Object.values(WASTE_RECORD_TYPE))
    .required(),
  exclusionReasons: Joi.array().items(Joi.string()).required(),
  tonnageDelta: Joi.number().required()
})

// Mirrors epr-backend: each bucket's rows are truncated to this cap, so a count
// at or above it means the listed rows are incomplete and the view shows a
// "too many to list" message instead.
export const MAX_ROWS_PER_BUCKET = 100

const rowsSchema = Joi.array().items(rowDetailSchema).max(MAX_ROWS_PER_BUCKET)

const balanceAffectingBucketSchema = Joi.object({
  count: nonNegativeInteger,
  tonnageDelta: Joi.number().required(),
  rows: rowsSchema
})

const nonBalanceAffectingBucketSchema = Joi.object({
  count: nonNegativeInteger,
  rows: rowsSchema
})

const periodStatusGroupSchema = Joi.object({
  balanceAffecting: balanceAffectingBucketSchema.required(),
  nonBalanceAffecting: nonBalanceAffectingBucketSchema.required()
})

const periodStatusByChangeSchema = Joi.object({
  added: periodStatusGroupSchema.required(),
  adjusted: periodStatusGroupSchema.required()
})

export const loadsByReportingPeriodSchema = Joi.object({
  openPeriodLoads: periodStatusByChangeSchema.required(),
  closedPeriodLoads: periodStatusByChangeSchema.required(),
  // Only the closed periods whose reported figures changed; drives the
  // resubmission messaging. Left absent (not defaulted) when the backend omits
  // it, so callers can tell "not shipped yet" (undefined -> fall back to the raw
  // closed-period counts) from "no figures changed" (empty array).
  periodsRequiringResubmission: Joi.array().items(periodRefSchema)
})

const affectedLaterYearRowsSchema = Joi.object({
  year: Joi.number().integer().required(),
  count: nonNegativeInteger,
  rows: Joi.array()
    .items(
      Joi.object({
        wasteRecordType: Joi.string()
          .valid(...Object.values(WASTE_RECORD_TYPE))
          .required(),
        rowId: Joi.string().required(),
        link: Joi.object({ rowId: Joi.string().required() }).required()
      })
    )
    .required()
})

const previousYearCorrectionsAfterDeadlineSchema = Joi.object({
  previousYear: Joi.number().integer().required(),
  count: nonNegativeInteger,
  rows: Joi.array()
    .items(
      Joi.object({
        wasteRecordType: Joi.string()
          .valid(...Object.values(WASTE_RECORD_TYPE))
          .required(),
        rowId: Joi.string().required(),
        previousYearRowId: Joi.string().required(),
        fields: Joi.array()
          .items(Joi.object({ field: Joi.string().required() }))
          .min(1)
          .required()
      })
    )
    .required()
})

const storedSummaryLogSchema = Joi.object({
  status: Joi.string()
    .valid(
      summaryLogStatuses.preprocessing,
      summaryLogStatuses.rejected,
      summaryLogStatuses.validating,
      summaryLogStatuses.invalid,
      summaryLogStatuses.validated,
      summaryLogStatuses.submitting,
      summaryLogStatuses.submitted,
      summaryLogStatuses.superseded,
      summaryLogStatuses.validationFailed,
      summaryLogStatuses.submissionFailed
    )
    .required(),
  validation: Joi.object({
    failures: Joi.array().items(validationFailureSchema).required(),
    concerns: Joi.object().optional(),
    counts: Joi.object({
      fatal: nonNegativeInteger,
      error: nonNegativeInteger,
      warning: nonNegativeInteger,
      total: nonNegativeInteger
    }).required()
  }).optional(),
  loads: loadsSchema.optional(),
  loadsByReportingPeriod: loadsByReportingPeriodSchema.optional(),
  affectedLaterYearRows: affectedLaterYearRowsSchema.optional(),
  previousYearCorrectionsAfterDeadline:
    previousYearCorrectionsAfterDeadlineSchema.optional(),
  processingType: Joi.string().optional(),
  material: Joi.string().optional(),
  accreditationNumber: Joi.string().optional(),
  year: Joi.number().integer().required(),
  accreditationId: Joi.string().allow(null).optional(),
  ledgerAccreditation: Joi.alternatives()
    .try(
      Joi.object({
        kind: Joi.string().valid(LEDGER_KINDS.ACCREDITED).required(),
        accreditationNumber: Joi.string().required()
      }),
      Joi.object({
        kind: Joi.string().valid(LEDGER_KINDS.REGISTERED_ONLY).required()
      })
    )
    .optional()
})

// Joi runs the conditional's test with the caller's stripUnknown, which would
// strip a stored log's fields and let it match the placeholder.
const placeholderSchema = Joi.object({
  status: Joi.string().valid(summaryLogStatuses.preprocessing).required()
}).prefs({ stripUnknown: false })

export const summaryLogStatusResponseSchema = Joi.alternatives().conditional(
  placeholderSchema,
  { then: placeholderSchema, otherwise: storedSummaryLogSchema }
)
