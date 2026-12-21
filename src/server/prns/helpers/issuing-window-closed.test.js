import { describe, expect, it } from 'vitest'

import { declarationsClosedRefusal } from '#server/common/test-helpers/december-waste-declaration-window.js'
import { issuingWindowClosedRefusal } from '#server/common/test-helpers/prn-issuing-window.js'

import { isIssuingWindowClosedRefusal } from './issuing-window-closed.js'

describe('#isIssuingWindowClosedRefusal', () => {
  it('recognises the relevant-year-closed refusal', () => {
    expect(isIssuingWindowClosedRefusal(issuingWindowClosedRefusal())).toBe(
      true
    )
  })

  it('ignores a refusal with another code', () => {
    expect(isIssuingWindowClosedRefusal(declarationsClosedRefusal())).toBe(
      false
    )
  })

  it('ignores an error the backend did not answer', () => {
    expect(isIssuingWindowClosedRefusal({})).toBe(false)
  })
})
