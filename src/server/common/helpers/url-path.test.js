import { describe, expect, it } from 'vitest'

import { path } from './url-path.js'

describe(path, () => {
  it('should encode each interpolated value and leave the literal parts alone', () => {
    const organisationId = 'org/1'
    const year = 2026

    expect(path`/v1/organisations/${organisationId}/reports/${year}`).toBe(
      '/v1/organisations/org%2F1/reports/2026'
    )
  })
})
