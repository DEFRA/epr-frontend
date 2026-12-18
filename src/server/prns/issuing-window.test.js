import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { createMockLogger } from '#server/common/test-helpers/logger-helper.js'
import { answersPrnIssuingWindow } from '#server/common/test-helpers/prn-issuing-window.js'
import { test } from '#vite/fixtures/server.js'

import {
  prnIssuingWindowAddress,
  readPrnIssuingWindow
} from './issuing-window.js'

const keys = {
  organisationNumber: toOrganisationNumber('500001'),
  registrationNumber: toRegistrationNumber('R26ER5001180114PL')
}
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

describe(readPrnIssuingWindow, () => {
  test('reads the window beside the accreditation’s PRNs', async ({ msw }) => {
    const requests = answersPrnIssuingWindow(msw)

    await expect(
      readPrnIssuingWindow(
        { keys, year: toYear(2026) },
        { backendToken, logger: createMockLogger() }
      )
    ).resolves.toStrictEqual({ status: 'open', period: { to: '2027-01-31' } })
    expect(requests.map((url) => new URL(url).pathname)).toStrictEqual([path])
  })

  test('leaves a window it cannot read as none, logging a PRN issuing warning', async ({
    msw
  }) => {
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}${path}`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )
    const logger = createMockLogger()

    await expect(
      readPrnIssuingWindow(
        { keys, year: toYear(2026) },
        { backendToken, logger }
      )
    ).resolves.toBeNull()
    expect(logger.warn).toHaveBeenCalledWith({
      message: 'Failed to read the PRN issuing window',
      err: expect.any(Error),
      event: { action: 'read_prn_issuing_window', reason: 'year=2026' }
    })
  })
})
