import { describe, expect } from 'vitest'

import { ACCREDITATION_STATUS } from '#domain/organisations/model.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { createMockLogger } from '#server/common/test-helpers/logger-helper.js'
import { it } from '#vite/fixtures/server.js'

import { readDecemberPartTonne } from './read-december-part-tonne.js'
import {
  backendHolds,
  balanceWithPartTonne
} from './test-helpers/transfer-fixtures.js'

const params = {
  keys: {
    organisationNumber: toOrganisationNumber('500001'),
    registrationNumber: toRegistrationNumber('R26ENG0001'),
    year: toYear(2026)
  },
  backendToken: toBackendToken('a-token'),
  logger: createMockLogger()
}

describe(readDecemberPartTonne, () => {
  it('reads the balance with its version and part-tonne', async ({ msw }) => {
    backendHolds(msw)

    await expect(readDecemberPartTonne(params)).resolves.toStrictEqual({
      breakdown: { december: 120.25, nonDecember: 380.1, total: 500.35 },
      tonnage: 0.25,
      version: '"6"'
    })
  })

  it.for([
    {
      description: 'the December balance is whole',
      answers: {
        wasteBalance: { ...balanceWithPartTonne, decemberPartTonne: 0 }
      }
    },
    {
      description: 'the balance has no December portion',
      answers: { wasteBalance: { amount: 10, availableAmount: 10 } }
    },
    {
      description: 'the accreditation accrues no December pool',
      answers: { mode: /** @type {const} */ ('none') }
    },
    {
      description: 'the December waste window has closed',
      answers: { declarationWindow: ACTIVITY_WINDOW_STATUS.CLOSED }
    },
    {
      description: 'the PRN issuing window has closed',
      answers: { issuingWindow: ACTIVITY_WINDOW_STATUS.CLOSED }
    },
    {
      description: 'the accreditation is suspended',
      answers: { accreditationStatus: ACCREDITATION_STATUS.SUSPENDED }
    }
  ])('is null when $description', async ({ answers }, { msw }) => {
    backendHolds(msw, answers)

    await expect(readDecemberPartTonne(params)).resolves.toBeNull()
  })
})
