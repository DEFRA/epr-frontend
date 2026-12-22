import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { answersPrnIssuingWindow } from '#server/common/test-helpers/prn-issuing-window.js'
import { test } from '#vite/fixtures/server.js'

import {
  findPrnIssuingWindow,
  isIssuingWindowClosed,
  prnIssuingWindowAddress
} from './issuing-window.js'

const keys = {
  organisationNumber: toOrganisationNumber('500001'),
  registrationNumber: toRegistrationNumber('R26ER5001180114PL')
}
const accreditationKeys = { ...keys, year: toYear(2026) }
const path =
  '/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/packaging-recycling-notes/issuing-window'
const backendToken = toBackendToken('mock-token')

describe(prnIssuingWindowAddress, () => {
  it('addresses the window beside the accreditation’s PRNs', () => {
    expect(prnIssuingWindowAddress({ keys, year: toYear(2026) })).toStrictEqual(
      { type: 'prnIssuingWindows', path }
    )
  })
})

describe(findPrnIssuingWindow, () => {
  test('reads the window beside the accreditation’s PRNs', async ({ msw }) => {
    const requests = answersPrnIssuingWindow(msw)

    await expect(
      findPrnIssuingWindow({ keys, year: toYear(2026) }, backendToken)
    ).resolves.toStrictEqual({
      status: 'open',
      period: { to: '2027-01-31', closesAt: '2027-01-31T23:30:00.000Z' }
    })
    expect(requests.map((url) => new URL(url).pathname)).toStrictEqual([path])
  })
})

describe(isIssuingWindowClosed, () => {
  test('has closed when the backend serves a closed window', async ({
    msw
  }) => {
    answersPrnIssuingWindow(msw, { status: 'closed' })

    await expect(
      isIssuingWindowClosed(accreditationKeys, backendToken)
    ).resolves.toBe(true)
  })

  test('has not closed while the backend serves an open window', async ({
    msw
  }) => {
    answersPrnIssuingWindow(msw)

    await expect(
      isIssuingWindowClosed(accreditationKeys, backendToken)
    ).resolves.toBe(false)
  })

  test('has not closed where the accreditation has no window', async ({
    msw
  }) => {
    answersPrnIssuingWindow(msw, { found: false })

    await expect(
      isIssuingWindowClosed(accreditationKeys, backendToken)
    ).resolves.toBe(false)
  })

  test('throws when the window cannot be read', async ({ msw }) => {
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}${path}`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    await expect(
      isIssuingWindowClosed(accreditationKeys, backendToken)
    ).rejects.toThrow(/500 Internal Server Error/)
  })
})
