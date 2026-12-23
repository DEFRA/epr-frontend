import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { answersDecemberWasteDeclarationWindow } from '#server/common/test-helpers/december-waste-declaration-window.js'
import { createMockLogger } from '#server/common/test-helpers/logger-helper.js'
import { it } from '#vite/fixtures/server.js'

import { readDecemberPartTonne } from './read-december-part-tonne.js'

/**
 * @import { SetupServer } from 'msw/node'
 */

const accreditationUrl = `${config.get('eprBackendUrl')}/organisations/500001/registrations/R26ENG0001/accreditations/2026`

const params = {
  keys: {
    organisationNumber: toOrganisationNumber('500001'),
    registrationNumber: toRegistrationNumber('R26ENG0001'),
    year: toYear(2026)
  },
  backendToken: toBackendToken('a-token'),
  logger: createMockLogger()
}

const balance = {
  amount: 500.35,
  availableAmount: 500.35,
  decemberAmount: 120.25,
  decemberAvailableAmount: 120.25,
  decemberPartTonne: 0.25,
  nonDecemberAvailableAmount: 380.1
}

/**
 * @param {SetupServer} msw
 * @param {{ wasteBalance?: object, mode?: 'pool' | 'manual' | 'none' }} [answers]
 */
const answersBackend = (msw, { wasteBalance = balance, mode = 'pool' } = {}) =>
  msw.use(
    http.get(`${accreditationUrl}/waste-balance`, () =>
      HttpResponse.json(wasteBalance, { headers: { etag: '"6"' } })
    ),
    http.get(
      `${accreditationUrl}/packaging-recycling-notes/december-prn-eligibility`,
      () => HttpResponse.json({ mode })
    )
  )

describe(readDecemberPartTonne, () => {
  it('reads the balance with its version and part-tonne', async ({ msw }) => {
    answersBackend(msw)
    answersDecemberWasteDeclarationWindow(msw)

    await expect(readDecemberPartTonne(params)).resolves.toStrictEqual({
      breakdown: { december: 120.25, nonDecember: 380.1, total: 500.35 },
      tonnage: 0.25,
      version: '"6"'
    })
  })

  it.for([
    {
      description: 'the December balance is whole',
      wasteBalance: { ...balance, decemberPartTonne: 0 },
      mode: /** @type {const} */ ('pool'),
      windowStatus: ACTIVITY_WINDOW_STATUS.OPEN
    },
    {
      description: 'the balance has no December portion',
      wasteBalance: { amount: 10, availableAmount: 10 },
      mode: /** @type {const} */ ('pool'),
      windowStatus: ACTIVITY_WINDOW_STATUS.OPEN
    },
    {
      description: 'the accreditation accrues no December pool',
      wasteBalance: balance,
      mode: /** @type {const} */ ('none'),
      windowStatus: ACTIVITY_WINDOW_STATUS.OPEN
    },
    {
      description: 'the December waste window has closed',
      wasteBalance: balance,
      mode: /** @type {const} */ ('pool'),
      windowStatus: ACTIVITY_WINDOW_STATUS.CLOSED
    }
  ])(
    'is null when $description',
    async ({ wasteBalance, mode, windowStatus }, { msw }) => {
      answersBackend(msw, { wasteBalance, mode })
      answersDecemberWasteDeclarationWindow(msw, { status: windowStatus })

      await expect(readDecemberPartTonne(params)).resolves.toBeNull()
    }
  )
})
