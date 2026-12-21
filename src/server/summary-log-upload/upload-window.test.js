import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { config } from '#config/config.js'
import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { createMockLogger } from '#server/common/test-helpers/logger-helper.js'
import { answersSummaryLogUploadWindow } from '#server/common/test-helpers/summary-log-upload-window.js'
import { test } from '#vite/fixtures/server.js'

import {
  readSummaryLogUploadWindow,
  summaryLogUploadWindowAddress
} from './upload-window.js'

const keys = {
  organisationNumber: toOrganisationNumber('500001'),
  registrationNumber: toRegistrationNumber('R26ER5001180114PL')
}

describe(summaryLogUploadWindowAddress, () => {
  it('addresses the registered-only window beside its upload', () => {
    expect(
      summaryLogUploadWindowAddress({
        keys,
        year: toYear(2026),
        kind: LEDGER_KINDS.REGISTERED_ONLY
      })
    ).toStrictEqual({
      type: 'summaryLogUploadWindows',
      path: '/organisations/500001/registrations/R26ER5001180114PL/summary-log-upload-windows/2026'
    })
  })

  it('addresses the accredited window beside its upload', () => {
    expect(
      summaryLogUploadWindowAddress({
        keys,
        year: toYear(2026),
        kind: LEDGER_KINDS.ACCREDITED
      })
    ).toStrictEqual({
      type: 'summaryLogUploadWindows',
      path: '/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/summary-log-upload-window'
    })
  })
})

describe(readSummaryLogUploadWindow, () => {
  const backendToken = toBackendToken('mock-token')
  const upload = { keys, year: toYear(2026), kind: LEDGER_KINDS.ACCREDITED }

  test('reads the window beside the upload', async ({ msw }) => {
    const requests = answersSummaryLogUploadWindow(msw)

    await expect(
      readSummaryLogUploadWindow({
        ...upload,
        backendToken,
        logger: createMockLogger()
      })
    ).resolves.toStrictEqual({ status: 'open', period: { to: '2027-02-27' } })
    expect(requests).toHaveLength(1)
  })

  test('leaves a window it cannot read as none, logging a summary log upload warning', async ({
    msw
  }) => {
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/summary-log-upload-window`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )
    const logger = createMockLogger()

    await expect(
      readSummaryLogUploadWindow({ ...upload, backendToken, logger })
    ).resolves.toBeNull()
    expect(logger.warn).toHaveBeenCalledWith({
      message: 'Failed to read the summary log upload window',
      err: expect.any(Error),
      event: {
        action: 'read_summary_log_upload_window',
        reason: 'year=2026 kind=accredited'
      }
    })
  })
})
