import { describe, expect, it } from 'vitest'

import { figuresAfterTransfer } from './figures-after-transfer.js'

describe(figuresAfterTransfer, () => {
  it('moves the part-tonne from December to non-December and keeps the total', () => {
    expect(
      figuresAfterTransfer(
        { december: 120.25, nonDecember: 380.1, total: 500.35 },
        0.25
      )
    ).toStrictEqual({ december: 120, nonDecember: 380.35, total: 500.35 })
  })

  it('keeps hundredths exact', () => {
    expect(
      figuresAfterTransfer(
        { december: 10.3, nonDecember: 0.1, total: 10.4 },
        0.3
      )
    ).toStrictEqual({ december: 10, nonDecember: 0.4, total: 10.4 })
  })
})
