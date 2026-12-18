import Boom from '@hapi/boom'
import { describe, expect, it } from 'vitest'

import { DECEMBER_WASTE_CONTROL } from './december-waste-control.js'
import {
  EXCEEDED_BALANCE,
  insufficientBalanceError,
  insufficientBalanceMessage,
  isInsufficientBalanceRefusal
} from './insufficient-balance-error.js'

const localise = (key, params) =>
  params ? `${key}:${JSON.stringify(params)}` : key

const wasteBalance = {
  amount: -1,
  availableAmount: -1,
  decemberAmount: 10,
  decemberAvailableAmount: 10,
  nonDecemberAvailableAmount: -11
}

/**
 * @param {Partial<Parameters<typeof insufficientBalanceMessage>[1]>} refusal
 */
const messageFor = (refusal) =>
  insufficientBalanceMessage(localise, {
    decemberWasteControlMode: DECEMBER_WASTE_CONTROL.selectPool,
    isDecemberWaste: true,
    exceededBalance: EXCEEDED_BALANCE.pool,
    noteType: 'PERN',
    wasteBalance,
    ...refusal
  })

describe(insufficientBalanceMessage, () => {
  it.each([true, false])(
    'states the total balance in pool mode when the combined balance was exceeded (December waste: %s)',
    (isDecemberWaste) => {
      expect(
        messageFor({
          isDecemberWaste,
          exceededBalance: EXCEEDED_BALANCE.combined
        })
      ).toBe(
        'prns:errors:insufficientTotalBalance:{"noteType":"PERN","balance":"-1.00"}'
      )
    }
  )

  it('states the December balance in pool mode when the December pool was exceeded', () => {
    expect(messageFor({ exceededBalance: EXCEEDED_BALANCE.pool })).toMatch(
      /^prns:errors:insufficientDecemberBalance/
    )
  })

  it('states the non-December balance in pool mode when the non-December pool was exceeded', () => {
    expect(
      messageFor({
        isDecemberWaste: false,
        exceededBalance: EXCEEDED_BALANCE.pool
      })
    ).toMatch(/^prns:errors:insufficientNonDecemberBalance/)
  })

  it('names the total balance without a figure when the combined balance was exceeded but the balance could not be read', () => {
    expect(
      messageFor({
        exceededBalance: EXCEEDED_BALANCE.combined,
        wasteBalance: null
      })
    ).toBe(
      'prns:errors:insufficientTotalBalanceWithoutFigure:{"noteType":"PERN"}'
    )
  })

  it.each([
    DECEMBER_WASTE_CONTROL.declareManually,
    DECEMBER_WASTE_CONTROL.none
  ])(
    'gives the general message in %s mode even when the combined balance was exceeded',
    (decemberWasteControlMode) => {
      expect(
        messageFor({
          decemberWasteControlMode,
          exceededBalance: EXCEEDED_BALANCE.combined
        })
      ).toMatch(/^prns:insufficientBalanceError/)
    }
  )
})

describe(isInsufficientBalanceRefusal, () => {
  it("recognises the backend's insufficient balance 409", () => {
    const refusal = Boom.conflict('Insufficient available waste balance')
    refusal.output.payload.code = 'INSUFFICIENT_AVAILABLE_BALANCE'

    expect(isInsufficientBalanceRefusal(refusal)).toBe(true)
  })

  it.each([
    ['a 409 without the code', Boom.conflict('Version conflict')],
    ['a 500', Boom.internal('Failed')],
    ['an error that is not a Boom', new Error('Network down')]
  ])('ignores %s', (_case, error) => {
    expect(isInsufficientBalanceRefusal(error)).toBe(false)
  })
})

describe(insufficientBalanceError, () => {
  it('puts the message inline on the tonnage field and in the summary', () => {
    expect(
      insufficientBalanceError(localise, {
        decemberWasteControlMode: DECEMBER_WASTE_CONTROL.none,
        exceededBalance: EXCEEDED_BALANCE.pool,
        noteType: 'PRN',
        wasteBalance
      })
    ).toStrictEqual({
      errors: { tonnage: { text: 'prns:insufficientBalanceError' } },
      errorSummary: {
        title: 'prns:errorSummaryTitle',
        list: [{ text: 'prns:insufficientBalanceError', href: '#tonnage' }]
      }
    })
  })
})
