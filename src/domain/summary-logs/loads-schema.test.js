import { describe, expect, it } from 'vitest'

import {
  loadCategorySchema,
  summaryLogStatusResponseSchema
} from './loads-schema.js'

describe('loadCategorySchema validation', () => {
  describe('rowIds', () => {
    it('should accept numeric string row-ids', () => {
      const { error } = loadCategorySchema.validate({
        count: 2,
        rowIds: ['1001', '099']
      })

      expect(error).toBeUndefined()
    })

    it('should reject a non-numeric row-id with a numeric-pattern error', () => {
      const { error } = loadCategorySchema.validate({
        count: 1,
        rowIds: ['12a']
      })

      expect(error?.message).toContain('numeric pattern')
    })

    it('should reject a row-id that is not a string', () => {
      const { error } = loadCategorySchema.validate({
        count: 1,
        rowIds: [1001]
      })

      expect(error?.message).toContain('must be a string')
    })
  })
})

describe('summaryLogStatusResponseSchema validation', () => {
  describe('year', () => {
    it('should reject a stored summary log without a year', () => {
      const { error } = summaryLogStatusResponseSchema.validate({
        status: 'invalid'
      })

      expect(error?.message).toContain('"year" is required')
    })

    it('should keep the year of a stored summary log when stripping unknown keys', () => {
      const { error, value } = summaryLogStatusResponseSchema.validate(
        { status: 'superseded', year: 2027 },
        { stripUnknown: true }
      )

      expect(error).toBeUndefined()
      expect(value.year).toBe(2027)
    })

    it('should accept the placeholder for a summary log not yet stored, which has no year', () => {
      const { error } = summaryLogStatusResponseSchema.validate({
        status: 'preprocessing'
      })

      expect(error).toBeUndefined()
    })

    it('should keep the fields of a stored preprocessing summary log when stripping unknown keys', () => {
      const { error, value } = summaryLogStatusResponseSchema.validate(
        { status: 'preprocessing', year: 2027, material: 'glass' },
        { stripUnknown: true }
      )

      expect(error).toBeUndefined()
      expect(value).toStrictEqual({
        status: 'preprocessing',
        year: 2027,
        material: 'glass'
      })
    })

    it('should reject a stored preprocessing summary log without a year when stripping unknown keys', () => {
      const { error } = summaryLogStatusResponseSchema.validate(
        { status: 'preprocessing', material: 'glass' },
        { stripUnknown: true }
      )

      expect(error?.message).toContain('"year" is required')
    })
  })

  describe('validation.failures location.rowId', () => {
    const failureWith = (location) => ({
      status: 'invalid',
      year: 2026,
      validation: {
        failures: [{ errorCode: 'MUST_BE_A_NUMBER', location }],
        counts: { fatal: 0, error: 1, warning: 0, total: 1 }
      }
    })

    it('should accept a numeric string row-id', () => {
      const { error } = summaryLogStatusResponseSchema.validate(
        failureWith({ table: 'RECEIVED_LOADS_FOR_REPROCESSING', rowId: '1001' })
      )

      expect(error).toBeUndefined()
    })

    it('should reject a non-numeric row-id with a numeric-pattern error', () => {
      const { error } = summaryLogStatusResponseSchema.validate(
        failureWith({ rowId: '12a' })
      )

      expect(error?.message).toContain('numeric pattern')
    })

    it('should preserve unknown location keys when stripping unknown keys', () => {
      const { value } = summaryLogStatusResponseSchema.validate(
        failureWith({
          sheet: 'Reprocessing',
          table: 'RECEIVED_LOADS_FOR_REPROCESSING',
          row: 8,
          rowId: '1001',
          column: 'D',
          header: 'NET_WEIGHT'
        }),
        { stripUnknown: true }
      )

      expect(value.validation.failures[0].location).toStrictEqual({
        sheet: 'Reprocessing',
        table: 'RECEIVED_LOADS_FOR_REPROCESSING',
        row: 8,
        rowId: '1001',
        column: 'D',
        header: 'NET_WEIGHT'
      })
    })
  })

  describe.each([
    {
      field: 'previousYearRowId',
      name: 'previous year row ID',
      errorCode: 'PREVIOUS_YEAR_ROW_RECEIVED_BY_OSR'
    },
    {
      field: 'alreadyLinkedRowId',
      name: 'already linked row ID',
      errorCode: 'PREVIOUS_YEAR_ROW_ALREADY_LINKED'
    }
  ])('validation.failures $field', ({ field, name, errorCode }) => {
    const failureWith = (rowId) => ({
      status: 'invalid',
      year: 2027,
      validation: {
        failures: [{ errorCode, [field]: rowId }],
        counts: { fatal: 1, error: 0, warning: 0, total: 1 }
      }
    })

    it(`accepts a numeric string ${name}`, () => {
      const { error } = summaryLogStatusResponseSchema.validate(
        failureWith('1500')
      )

      expect(error).toBeUndefined()
    })

    it(`rejects a non-numeric ${name}`, () => {
      const { error } = summaryLogStatusResponseSchema.validate(
        failureWith('15a')
      )

      expect(error?.message).toContain('numeric pattern')
    })
  })

  describe('loadsByReportingPeriod', () => {
    // Mirrors the backend loadsByReportingPeriod contract: both periods, both
    // change types, and both buckets, with a negative tonnageDelta to represent
    // an adjustment that reduces the waste balance.
    const loadsByReportingPeriod = {
      openPeriodLoads: {
        added: {
          balanceAffecting: { count: 5, tonnageDelta: 10 },
          nonBalanceAffecting: { count: 2 }
        },
        adjusted: {
          balanceAffecting: { count: 3, tonnageDelta: 6 },
          nonBalanceAffecting: { count: 1 }
        }
      },
      closedPeriodLoads: {
        added: {
          balanceAffecting: { count: 4, tonnageDelta: 8 },
          nonBalanceAffecting: { count: 0 }
        },
        adjusted: {
          balanceAffecting: { count: 2, tonnageDelta: -4 },
          nonBalanceAffecting: { count: 1 }
        }
      },
      periodsRequiringResubmission: [
        { year: 2025, cadence: 'monthly', period: 1 }
      ]
    }

    it('should accept a realistic payload and preserve it intact when stripping unknown keys', () => {
      const { error, value } = summaryLogStatusResponseSchema.validate(
        { status: 'validated', year: 2026, loadsByReportingPeriod },
        { stripUnknown: true }
      )

      expect(error).toBeUndefined()
      // Guards against the field being dropped on the floor: before it was added
      // to the schema, stripUnknown would have removed it from the response.
      expect(value.loadsByReportingPeriod).toStrictEqual(loadsByReportingPeriod)
    })

    it('should leave periodsRequiringResubmission absent when the backend omits it', () => {
      const { openPeriodLoads, closedPeriodLoads } = loadsByReportingPeriod

      const { error, value } = summaryLogStatusResponseSchema.validate(
        {
          status: 'validated',
          year: 2026,
          loadsByReportingPeriod: { openPeriodLoads, closedPeriodLoads }
        },
        { stripUnknown: true }
      )

      expect(error).toBeUndefined()
      expect(
        value.loadsByReportingPeriod.periodsRequiringResubmission
      ).toBeUndefined()
    })

    it('should reject a payload missing a required bucket', () => {
      const { error } = summaryLogStatusResponseSchema.validate({
        status: 'validated',
        year: 2026,
        loadsByReportingPeriod: {
          ...loadsByReportingPeriod,
          openPeriodLoads: {
            added: { balanceAffecting: { count: 5, tonnageDelta: 10 } },
            adjusted: loadsByReportingPeriod.openPeriodLoads.adjusted
          }
        }
      })

      expect(error?.message).toContain('nonBalanceAffecting')
    })

    it('should reject a balance-affecting bucket missing its tonnageDelta', () => {
      const { error } = summaryLogStatusResponseSchema.validate({
        status: 'validated',
        year: 2026,
        loadsByReportingPeriod: {
          ...loadsByReportingPeriod,
          openPeriodLoads: {
            added: {
              balanceAffecting: { count: 5 },
              nonBalanceAffecting: { count: 2 }
            },
            adjusted: loadsByReportingPeriod.openPeriodLoads.adjusted
          }
        }
      })

      expect(error?.message).toContain('tonnageDelta')
    })
  })
})

describe('previousYearCorrectionsAfterDeadline', () => {
  const previousYearCorrectionsAfterDeadline = {
    previousYear: 2026,
    count: 1,
    rows: [
      {
        wasteRecordType: 'exported',
        rowId: '1001',
        previousYearRowId: '1500',
        fields: [{ field: 'DID_WASTE_PASS_THROUGH_AN_INTERIM_SITE' }]
      }
    ]
  }

  it('keeps the previous-year corrections after the deadline when stripping unknown keys', () => {
    const { error, value } = summaryLogStatusResponseSchema.validate(
      { status: 'validated', year: 2027, previousYearCorrectionsAfterDeadline },
      { stripUnknown: true }
    )

    expect(error).toBeUndefined()
    expect(value.previousYearCorrectionsAfterDeadline).toStrictEqual(
      previousYearCorrectionsAfterDeadline
    )
  })

  it('rejects a corrected row without the previous year row ID', () => {
    const { previousYearRowId: _, ...rowWithoutLink } =
      previousYearCorrectionsAfterDeadline.rows[0]

    const { error } = summaryLogStatusResponseSchema.validate({
      status: 'validated',
      year: 2027,
      previousYearCorrectionsAfterDeadline: {
        ...previousYearCorrectionsAfterDeadline,
        rows: [rowWithoutLink]
      }
    })

    expect(error?.message).toBe(
      '"previousYearCorrectionsAfterDeadline.rows[0].previousYearRowId" is required'
    )
  })
  it('rejects a corrected row that names no column', () => {
    const { error } = summaryLogStatusResponseSchema.validate({
      status: 'validated',
      year: 2027,
      previousYearCorrectionsAfterDeadline: {
        ...previousYearCorrectionsAfterDeadline,
        rows: [{ ...previousYearCorrectionsAfterDeadline.rows[0], fields: [] }]
      }
    })

    expect(error?.message).toBe(
      '"previousYearCorrectionsAfterDeadline.rows[0].fields" must contain at least 1 items'
    )
  })
})
