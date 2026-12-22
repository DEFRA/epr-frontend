import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { config } from '#config/config.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { answersDecemberWasteDeclarationWindow } from '#server/common/test-helpers/december-waste-declaration-window.js'
import { test } from '#vite/fixtures/server.js'

import { DECEMBER_WASTE_CONTROL } from './december-waste-control.js'
import {
  readDecemberWasteChoice,
  resolveDecemberWasteControl
} from './resolve-december-waste-choice.js'

const localise = (key, params) =>
  params ? `${key}:${JSON.stringify(params)}` : key

/**
 * Narrows a DecemberWasteControl to its pool-mode shape for assertions.
 * @param {DecemberWasteControl} control
 */
const asPoolControl = (control) => {
  expect(control.mode).toBe(DECEMBER_WASTE_CONTROL.selectPool)
  return /** @type {Extract<DecemberWasteControl, { mode: 'pool' }>} */ (
    control
  )
}

/**
 * @import { DecemberWasteControl } from './resolve-december-waste-choice.js'
 */

describe(resolveDecemberWasteControl, () => {
  describe('pool mode', () => {
    it('shows the balance radios when the accreditation accrues December and the window is open', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'pool', isDeclarationWindowOpen: true },
        localise,
        'PRNs',
        {
          amount: 60,
          availableAmount: 60,
          decemberAmount: 50,
          decemberAvailableAmount: 50,
          nonDecemberAvailableAmount: 10
        }
      )

      const control = asPoolControl(result)
      expect(control.items).toStrictEqual([
        {
          value: 'true',
          text: localise('prns:create:decemberBalanceOption', {
            balance: '50.00'
          })
        },
        {
          value: 'false',
          text: localise('prns:create:nonDecemberBalanceOption', {
            balance: '10.00'
          })
        }
      ])
      expect(control.insetText).toBe(
        localise('prns:create:wasteBalanceEitherText', {
          noteTypePlural: 'PRNs'
        })
      )
    })

    it('reserves December out of the general figure', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'pool', isDeclarationWindowOpen: true },
        localise,
        'PRNs',
        {
          amount: 80,
          availableAmount: 80,
          decemberAvailableAmount: 50,
          nonDecemberAvailableAmount: 30
        }
      )

      expect(asPoolControl(result).items[1].text).toBe(
        localise('prns:create:nonDecemberBalanceOption', { balance: '30.00' })
      )
    })

    it('renders the December option at 0.00 when the pool is not present on the balance', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'pool', isDeclarationWindowOpen: true },
        localise,
        'PRNs',
        { amount: 60, availableAmount: 60 }
      )

      expect(asPoolControl(result).items[0].text).toBe(
        localise('prns:create:decemberBalanceOption', { balance: '0.00' })
      )
    })

    it('treats a missing waste balance as zero', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'pool', isDeclarationWindowOpen: true },
        localise,
        'PRNs',
        null
      )

      const control = asPoolControl(result)
      expect(control.items[0].text).toBe(
        localise('prns:create:decemberBalanceOption', { balance: '0.00' })
      )
      expect(control.items[1].text).toBe(
        localise('prns:create:nonDecemberBalanceOption', { balance: '0.00' })
      )
    })
  })

  describe('manual mode', () => {
    it('shows the Yes/No question when the accreditation declares manually and the window is open', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'manual', isDeclarationWindowOpen: true },
        localise,
        'PRNs'
      )

      expect(result).toStrictEqual({
        mode: DECEMBER_WASTE_CONTROL.declareManually,
        legend: localise('prns:create:decemberWasteLegend'),
        items: [
          { value: 'false', text: localise('prns:decemberWasteNo') },
          { value: 'true', text: localise('prns:decemberWasteYes') }
        ]
      })
    })
  })

  describe('none mode', () => {
    it('shows no control when the window is closed', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'pool', isDeclarationWindowOpen: false },
        localise,
        'PRNs'
      )

      expect(result).toStrictEqual({ mode: DECEMBER_WASTE_CONTROL.none })
    })

    it('shows no control when the accreditation type resolves to none', () => {
      const result = resolveDecemberWasteControl(
        { mode: 'none', isDeclarationWindowOpen: true },
        localise,
        'PRNs'
      )

      expect(result).toStrictEqual({ mode: DECEMBER_WASTE_CONTROL.none })
    })
  })
})

describe(readDecemberWasteChoice, () => {
  test('reads the mode and whether December waste can be declared today', async ({
    msw
  }) => {
    answersDecemberWasteDeclarationWindow(msw, { status: 'closed' })
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/packaging-recycling-notes/december-prn-eligibility`,
        () => HttpResponse.json({ mode: 'pool' })
      )
    )

    await expect(
      readDecemberWasteChoice(
        {
          organisationNumber: toOrganisationNumber('500001'),
          registrationNumber: toRegistrationNumber('R26ER5001180114PL'),
          year: toYear(2026)
        },
        toBackendToken('mock-token')
      )
    ).resolves.toStrictEqual({ mode: 'pool', isDeclarationWindowOpen: false })
  })
})
