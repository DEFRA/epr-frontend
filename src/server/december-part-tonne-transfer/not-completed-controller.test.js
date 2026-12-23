import { getByRole } from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { it } from '#vite/fixtures/server.js'

import {
  backendAnswersTransfer,
  backendHolds,
  confirmUrl,
  homepage,
  operator,
  submitConfirmation
} from './test-helpers/transfer-fixtures.js'

const notCompletedUrl = `${confirmUrl}/not-completed`

describe('the This transfer cannot be completed page', () => {
  beforeAll(() => {
    config.set('featureFlags.decemberPartTonneTransfer', true)
  })

  afterAll(() => {
    config.set('featureFlags.decemberPartTonneTransfer', false)
  })

  it('names the tonnage the operator confirmed', async ({ server, msw }) => {
    backendHolds(msw)
    backendAnswersTransfer(msw, { status: 412, code: 'precondition-failed' })
    const { cookie } = await submitConfirmation(server, { answer: 'yes' })

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: notCompletedUrl,
      auth: operator,
      headers: { cookie }
    })

    const main = getByRole(
      new JSDOM(String(result)).window.document.body,
      'main'
    )
    expect(statusCode).toBe(statusCodes.ok)
    expect(getByRole(main, 'heading', { level: 1 }).textContent).toBe(
      'This transfer cannot be completed'
    )
    expect(main.textContent).toContain(
      'Your waste balance has changed since you said that you wanted to transfer 0.25 tonnes to your non-December waste balance.'
    )
    expect(main.textContent).toContain(
      'Return to the material dashboard to decide whether you still want to make a balance transfer.'
    )
    expect(
      getByRole(main, 'button', { name: 'Return to dashboard' }).getAttribute(
        'href'
      )
    ).toBe(homepage)
  })

  it('says the transfer cannot be made at the moment once it is no longer allowed', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    backendAnswersTransfer(msw, {
      status: 409,
      code: 'waste-balance-transfers-closed'
    })
    const { cookie } = await submitConfirmation(server, { answer: 'yes' })

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: notCompletedUrl,
      auth: operator,
      headers: { cookie }
    })

    const main = getByRole(
      new JSDOM(String(result)).window.document.body,
      'main'
    )
    expect(statusCode).toBe(statusCodes.ok)
    expect(getByRole(main, 'heading', { level: 1 }).textContent).toBe(
      'This transfer cannot be completed'
    )
    expect(main.textContent).toContain(
      'You cannot transfer 0.25 tonnes to your non-December waste balance at the moment.'
    )
    expect(main.textContent).not.toContain('Return to the material dashboard')
  })

  it('returns to the homepage when no transfer was refused', async ({
    server
  }) => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: notCompletedUrl,
      auth: operator
    })

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe(homepage)
  })
})
