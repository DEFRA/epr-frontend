import { TONNAGE_BAND } from '#domain/organisations/model.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { describe, expect, it } from 'vitest'
import {
  isAccreditationActive,
  isAccreditationApproved
} from './accreditation-helpers.js'

/** @import { AccreditationStatus } from '#domain/organisations/model.js' */

describe(isAccreditationActive, () => {
  it.each([
    { current: 'approved', expected: true },
    { current: 'suspended', expected: true },
    { current: 'created', expected: false },
    { current: 'rejected', expected: false },
    { current: 'cancelled', expected: false }
  ])(
    'returns $expected for $current accreditation',
    ({ current, expected }) => {
      const accreditation = {
        accreditationNumber: toAccreditationNumber('ACC-001'),
        prnIssuance: { tonnageBand: TONNAGE_BAND.UP_TO_500 },
        status: {
          current: /** @type {AccreditationStatus} */ (current),
          timeline: []
        }
      }

      expect(isAccreditationActive(accreditation)).toBe(expected)
    }
  )

  it('returns false for a year with no accreditation', () => {
    expect(isAccreditationActive(undefined)).toBe(false)
  })
})

describe(isAccreditationApproved, () => {
  it.each([
    { current: 'approved', expected: true },
    { current: 'suspended', expected: false },
    { current: 'cancelled', expected: false }
  ])(
    'returns $expected for $current accreditation',
    ({ current, expected }) => {
      const accreditation = {
        accreditationNumber: toAccreditationNumber('ACC-001'),
        prnIssuance: { tonnageBand: TONNAGE_BAND.UP_TO_500 },
        status: {
          current: /** @type {AccreditationStatus} */ (current),
          timeline: []
        }
      }

      expect(isAccreditationApproved(accreditation)).toBe(expected)
    }
  )
})
