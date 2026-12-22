import Boom from '@hapi/boom'
import { describe, expect, it } from 'vitest'

import { answerIssuingWindowClosed } from './issuing-window-closed.js'

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 */

const h = /** @type {ResponseToolkit} */ ({ continue: Symbol('continue') })

/**
 * @param {unknown} response
 */
const requestAnswered = (response) =>
  /** @type {Parameters<typeof answerIssuingWindowClosed>[0]} */ ({ response })

describe(answerIssuingWindowClosed, () => {
  it('lets a backend refusal with another code through', async () => {
    const refusal = Boom.conflict()
    Object.assign(refusal.output, {
      payload: { errors: [{ status: '409', code: 'another-code' }] }
    })

    expect(await answerIssuingWindowClosed(requestAnswered(refusal), h)).toBe(
      h.continue
    )
  })

  it('lets any other error through', async () => {
    expect(
      await answerIssuingWindowClosed(requestAnswered(Boom.conflict()), h)
    ).toBe(h.continue)
  })

  it('lets a page through', async () => {
    expect(
      await answerIssuingWindowClosed(requestAnswered({ statusCode: 200 }), h)
    ).toBe(h.continue)
  })
})
