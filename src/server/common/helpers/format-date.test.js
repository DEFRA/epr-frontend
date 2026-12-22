import { describe, expect, it } from 'vitest'

import { formatDate, formatDateShort } from './format-date.js'

describe(formatDate, () => {
  it('should format a date with year by default', () => {
    expect(formatDate('2026-02-15T15:09:00.000Z')).toBe('15 February 2026')
  })

  it('should format the first day of the year', () => {
    expect(formatDate('2026-01-01T00:00:00.000Z')).toBe('1 January 2026')
  })

  it('should format date-only strings', () => {
    expect(formatDate('2025-12-25')).toBe('25 December 2025')
  })

  it('should use UTC to avoid timezone shifts', () => {
    expect(formatDate('2026-08-18T23:30:00.000Z')).toBe('18 August 2026')
  })

  it('should omit year when includeYear is false', () => {
    expect(formatDate('2026-02-15T15:09:00.000Z', { includeYear: false })).toBe(
      '15 February'
    )
  })

  it('should format as dd/mm/yyyy with two-digit day and month styles', () => {
    expect(
      formatDate('2028-01-03', { dayStyle: '2-digit', monthStyle: '2-digit' })
    ).toBe('03/01/2028')
  })

  it('should read a date in the zone the caller names', () => {
    expect(
      formatDate('2026-08-18T23:30:00.000Z', { timeZone: 'Europe/London' })
    ).toBe('19 August 2026')
  })

  it('should return empty string for null input', () => {
    expect(formatDate(null)).toBe('')
  })

  it('should return empty string for undefined input', () => {
    expect(formatDate(undefined)).toBe('')
  })

  it('should return empty string for invalid date string', () => {
    expect(formatDate('not-a-date')).toBe('')
  })
})

describe(formatDateShort, () => {
  it('should format a date with short month and year by default', () => {
    expect(formatDateShort('2026-02-15T15:09:00.000Z')).toBe('15 Feb 2026')
  })

  it('should format the first day of the year', () => {
    expect(formatDateShort('2026-01-01T00:00:00.000Z')).toBe('1 Jan 2026')
  })

  it('should format date-only strings', () => {
    expect(formatDateShort('2025-12-25')).toBe('25 Dec 2025')
  })

  it('should use UTC to avoid timezone shifts', () => {
    expect(formatDateShort('2026-08-18T23:30:00.000Z')).toBe('18 Aug 2026')
  })

  it('shows September as Sep, not Sept', () => {
    expect(formatDateShort('2026-09-05')).toBe('5 Sep 2026')
  })

  it('should read a date in the zone the caller names', () => {
    expect(
      formatDateShort('2026-08-18T23:30:00.000Z', {
        timeZone: 'Europe/London'
      })
    ).toBe('19 Aug 2026')
  })

  it('should omit year when includeYear is false', () => {
    expect(
      formatDateShort('2026-02-15T15:09:00.000Z', { includeYear: false })
    ).toBe('15 Feb')
  })

  it('should return empty string for null input', () => {
    expect(formatDateShort(null)).toBe('')
  })

  it('should return empty string for undefined input', () => {
    expect(formatDateShort(undefined)).toBe('')
  })

  it('should return empty string for invalid date string', () => {
    expect(formatDateShort('not-a-date')).toBe('')
  })
})
