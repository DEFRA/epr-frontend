import { getByRole } from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { answersDecemberWasteDeclarationWindow } from '#server/common/test-helpers/december-waste-declaration-window.js'
import { it } from '#vite/fixtures/server.js'

import {
  backendAnswersTransfer,
  backendHolds,
  balanceAfterTransfer,
  confirmUrl,
  cookiesAfter,
  homepage,
  operator,
  submitConfirmation
} from './test-helpers/transfer-fixtures.js'

const transferredUrl = `${confirmUrl}/transferred`

describe('the Transfer complete page', () => {
  beforeAll(() => {
    config.set('featureFlags.decemberPartTonneTransfer', true)
  })

  afterAll(() => {
    config.set('featureFlags.decemberPartTonneTransfer', false)
  })

  it('shows the balances after the transfer once', async ({ server, msw }) => {
    backendHolds(msw)
    backendAnswersTransfer(msw, { status: 201 })
    const { cookie } = await submitConfirmation(server, { answer: 'yes' })
    backendHolds(msw, { wasteBalance: balanceAfterTransfer })

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: transferredUrl,
      auth: operator,
      headers: { cookie }
    })

    const main = getByRole(
      new JSDOM(String(result)).window.document.body,
      'main'
    )
    expect(statusCode).toBe(statusCodes.ok)
    expect(getByRole(main, 'heading', { level: 1 }).textContent?.trim()).toBe(
      'Waste balance transfer complete'
    )
    expect(
      main
        .querySelector('[data-testid="balances-after-transfer"]')
        ?.textContent?.replaceAll(/\s+/g, ' ')
        .trim()
    ).toBe(
      'December waste balance: 120.00 tonnes Non-December waste balance: 380.35 tonnes Total tonnage: 500.35 tonnes'
    )
    expect(main.textContent).toContain(
      'You can transfer part-tonne increments into your non-December waste balance before 11:30pm on 31 January 2027.'
    )
    expect(
      getByRole(main, 'button', { name: 'Return to dashboard' }).getAttribute(
        'href'
      )
    ).toBe(homepage)
  })

  it('leaves out the last day when the December waste window cannot be found', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    backendAnswersTransfer(msw, { status: 201 })
    const { cookie } = await submitConfirmation(server, { answer: 'yes' })
    backendHolds(msw, { wasteBalance: balanceAfterTransfer })
    answersDecemberWasteDeclarationWindow(msw, { found: false })

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: transferredUrl,
      auth: operator,
      headers: { cookie }
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(String(result)).not.toContain(
      'You can transfer part-tonne increments'
    )
  })

  it('returns to the homepage on reload', async ({ server, msw }) => {
    backendHolds(msw)
    backendAnswersTransfer(msw, { status: 201 })
    const { cookie } = await submitConfirmation(server, { answer: 'yes' })
    const firstVisit = await server.inject({
      method: 'GET',
      url: transferredUrl,
      auth: operator,
      headers: { cookie }
    })

    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: transferredUrl,
      auth: operator,
      headers: {
        cookie: cookiesAfter(firstVisit.headers['set-cookie'], cookie)
      }
    })

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe(homepage)
  })

  it("returns to the homepage after another accreditation's transfer", async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    backendAnswersTransfer(msw, { status: 201 })
    const { cookie } = await submitConfirmation(server, { answer: 'yes' })
    const otherHomepage =
      '/organisations/500001/registrations/R26ENG0002/accreditations/2026'

    const { headers } = await server.inject({
      method: 'GET',
      url: `${otherHomepage}/december-part-tonne-transfer/transferred`,
      auth: operator,
      headers: { cookie }
    })

    expect(headers.location).toBe(otherHomepage)
  })

  it('returns to the homepage when no transfer was made', async ({
    server
  }) => {
    const { headers } = await server.inject({
      method: 'GET',
      url: transferredUrl,
      auth: operator
    })

    expect(headers.location).toBe(homepage)
  })
})
