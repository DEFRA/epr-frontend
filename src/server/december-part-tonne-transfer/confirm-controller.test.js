import { getAllByRole, getByRole, queryByRole } from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { SCOPES } from '#server/auth/scopes.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import { it } from '#vite/fixtures/server.js'

import {
  backendAnswersTransfer,
  backendHolds,
  balanceWithPartTonne,
  confirmUrl,
  homepage,
  operator,
  submitConfirmation
} from './test-helpers/transfer-fixtures.js'

/**
 * @param {unknown} html
 */
const mainOf = (html) =>
  getByRole(new JSDOM(String(html)).window.document.body, 'main')

describe('the December part-tonne transfer confirmation', () => {
  beforeAll(() => {
    config.set('featureFlags.decemberPartTonneTransfer', true)
  })

  afterAll(() => {
    config.set('featureFlags.decemberPartTonneTransfer', false)
  })

  describe('GET', () => {
    const showConfirmation = async ({ server, msw }) => {
      backendHolds(msw)

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: confirmUrl,
        auth: operator
      })

      return { statusCode, main: mainOf(result) }
    }

    it('asks whether to transfer the part-tonne', async ({ server, msw }) => {
      const { statusCode, main } = await showConfirmation({ server, msw })

      expect(statusCode).toBe(statusCodes.ok)
      expect(getByRole(main, 'heading', { level: 1 }).textContent).toBe(
        'Are you sure that you want to make this transfer?'
      )
      expect(main.textContent).toContain(
        'Waste balance transfers cannot be undone.'
      )
      expect(main.textContent).toContain(
        'Do you definitely want to transfer 0.25 tonnes from your December waste balance into your non-December waste balance?'
      )
    })

    it('shows the balances after the transfer', async ({ server, msw }) => {
      const { main } = await showConfirmation({ server, msw })

      expect(
        getAllByRole(
          main.querySelector('[data-testid="figures-after-transfer"]'),
          'listitem'
        ).map((item) => item.textContent)
      ).toStrictEqual([
        'December waste balance will be 120.00 tonnes',
        'non-December waste balance will be 380.35 tonnes',
        'total tonnage will still be 500.35 tonnes'
      ])
    })

    it('offers Yes and No, and Cancel back to the homepage', async ({
      server,
      msw
    }) => {
      const { main } = await showConfirmation({ server, msw })

      expect(
        getAllByRole(main, 'radio').map((radio) =>
          radio.closest('.govuk-radios__item')?.textContent?.trim()
        )
      ).toStrictEqual([
        'Yes, transfer 0.25 tonnes to our non-December waste balance',
        'No, do not make the transfer'
      ])
      expect(
        getByRole(main, 'button', { name: 'Cancel' }).getAttribute('href')
      ).toBe(homepage)
    })

    it('puts the tonnage and the balance version in the form', async ({
      server,
      msw
    }) => {
      backendHolds(msw)

      const { result } = await server.inject({
        method: 'GET',
        url: confirmUrl,
        auth: operator
      })

      const form = mainOf(result).querySelector('form')
      expect(
        form?.querySelector('[name="tonnage"]')?.getAttribute('value')
      ).toBe('0.25')
      expect(
        form?.querySelector('[name="version"]')?.getAttribute('value')
      ).toBe('"6"')
    })

    it('shows a session that cannot write the page without the form', async ({
      server,
      msw
    }) => {
      backendHolds(msw)

      const { statusCode, result } = await server.inject({
        method: 'GET',
        url: confirmUrl,
        auth: buildMockAuth({ scope: [SCOPES.organisationRead] })
      })

      const main = mainOf(result)
      expect(statusCode).toBe(statusCodes.ok)
      expect(getByRole(main, 'heading', { level: 1 }).textContent).toBe(
        'Are you sure that you want to make this transfer?'
      )
      expect(main.querySelector('form')).toBeNull()
    })

    it.for([
      {
        description: 'the December balance is whole',
        answers: {
          wasteBalance: { ...balanceWithPartTonne, decemberPartTonne: 0 }
        }
      },
      {
        description: 'the accreditation accrues no December pool',
        answers: { mode: /** @type {const} */ ('manual') }
      },
      {
        description: 'the December waste window has closed',
        answers: { declarationWindow: ACTIVITY_WINDOW_STATUS.CLOSED }
      }
    ])(
      'returns to the homepage when $description',
      async ({ answers }, { server, msw }) => {
        backendHolds(msw, answers)

        const { statusCode, headers } = await server.inject({
          method: 'GET',
          url: confirmUrl,
          auth: operator
        })

        expect(statusCode).toBe(statusCodes.found)
        expect(headers.location).toBe(homepage)
      }
    )
  })

  describe('POST', () => {
    it('asks for an answer when Continue is pressed with none', async ({
      server,
      msw
    }) => {
      backendHolds(msw)
      const requests = backendAnswersTransfer(msw, { status: 201 })

      const { response } = await submitConfirmation(server, {})

      const main = mainOf(response.result)
      expect(response.statusCode).toBe(statusCodes.ok)
      expect(
        getByRole(main, 'alert').querySelector('a')?.textContent?.trim()
      ).toBe('Select yes if you want to make this transfer')
      expect(main.querySelector('.govuk-error-message')?.textContent).toContain(
        'Select yes if you want to make this transfer'
      )
      expect(requests).toStrictEqual([])
    })

    it('returns to the homepage on No without transferring', async ({
      server,
      msw
    }) => {
      backendHolds(msw)
      const requests = backendAnswersTransfer(msw, { status: 201 })

      const { response } = await submitConfirmation(server, { answer: 'no' })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers.location).toBe(homepage)
      expect(requests).toStrictEqual([])
    })

    it('transfers the tonnage the page showed on Yes, based on its version', async ({
      server,
      msw
    }) => {
      backendHolds(msw)
      const requests = backendAnswersTransfer(msw, { status: 201 })

      const { response } = await submitConfirmation(server, { answer: 'yes' })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers.location).toBe(`${confirmUrl}/transferred`)
      expect(requests).toStrictEqual([
        {
          ifMatch: '"6"',
          body: {
            data: {
              type: 'wasteBalanceTransfers',
              attributes: { kind: 'decemberPartTonne', tonnage: 0.25 }
            }
          }
        }
      ])
    })

    it.for([
      { status: 412, code: 'precondition-failed' },
      { status: 409, code: 'waste-balance-changed' },
      { status: 409, code: 'nothing-to-transfer' }
    ])(
      'shows the transfer cannot be completed when the backend refuses with $code',
      async ({ status, code }, { server, msw }) => {
        backendHolds(msw)
        backendAnswersTransfer(msw, { status, code })

        const { response } = await submitConfirmation(server, {
          answer: 'yes'
        })

        expect(response.headers.location).toBe(`${confirmUrl}/not-completed`)
      }
    )

    it.for([
      { status: 403, code: 'accreditation-not-approved' },
      { status: 409, code: 'waste-balance-transfers-closed' }
    ])(
      'shows This transfer cannot be completed when the backend refuses with $code',
      async ({ status, code }, { server, msw }) => {
        backendHolds(msw)
        backendAnswersTransfer(msw, { status, code })

        const { response } = await submitConfirmation(server, {
          answer: 'yes'
        })

        expect(response.headers.location).toBe(`${confirmUrl}/not-completed`)
      }
    )

    it('shows the error page when the backend refuses part-tonne-mismatch', async ({
      server,
      msw
    }) => {
      backendHolds(msw)
      backendAnswersTransfer(msw, { status: 422, code: 'part-tonne-mismatch' })

      const { response } = await submitConfirmation(server, { answer: 'yes' })

      expect(response.statusCode).toBe(statusCodes.unprocessableEntity)
    })

    it('refuses a form the page did not write', async ({ server, msw }) => {
      backendHolds(msw)

      const { response } = await submitConfirmation(server, {
        answer: 'yes',
        tonnage: '-1'
      })

      expect(response.statusCode).toBe(statusCodes.badRequest)
    })

    it('refuses a session that cannot write', async ({ server, msw }) => {
      backendHolds(msw)
      const readOnly = buildMockAuth({ scope: [SCOPES.organisationRead] })

      const { statusCode } = await server.inject({
        method: 'POST',
        url: confirmUrl,
        auth: readOnly,
        payload: { answer: 'yes', tonnage: '0.25', version: '"6"' }
      })

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })

  it('offers no confirmation to a year the service does not answer for', async ({
    server
  }) => {
    const { statusCode } = await server.inject({
      method: 'GET',
      url: confirmUrl.replace('/2026/', '/1999/'),
      auth: operator
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it('links Back to the homepage', async ({ server, msw }) => {
    backendHolds(msw)

    const { result } = await server.inject({
      method: 'GET',
      url: confirmUrl,
      auth: operator
    })

    const body = new JSDOM(String(result)).window.document.body
    expect(
      queryByRole(body, 'link', { name: 'Back' })?.getAttribute('href')
    ).toBe(homepage)
  })
})
