import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { STANDING } from '#domain/registration.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { createMockLogger } from '#server/common/test-helpers/logger-helper.js'
import { buildRegistrationView } from '#server/common/test-helpers/organisation-view-fixtures.js'
import { answersPrnIssuingWindow } from '#server/common/test-helpers/prn-issuing-window.js'
import { answersSummaryLogUploadWindow } from '#server/common/test-helpers/summary-log-upload-window.js'
import { test } from '#vite/fixtures/server.js'

import {
  NO_ACTIVITY_WINDOWS,
  readActivityWindows
} from './read-activity-windows.js'

const keys = {
  organisationNumber: toOrganisationNumber('500001'),
  registrationNumber: toRegistrationNumber('R26ER5001180114PL')
}
const year = toYear(2026)
const session = () => ({
  readsSummaryLogUploads: true,
  backendToken: toBackendToken('mock-token'),
  logger: createMockLogger()
})

const accredited = buildRegistrationView()
const registeredOnly = buildRegistrationView({
  accreditations: {},
  standingByDate: {
    2026: { '2026-01-01': { standing: STANDING.REGISTERED_ONLY } }
  }
})

const open = (to) => ({ status: 'open', period: { to } })

const prnIssuingOpen = {
  status: 'open',
  period: { to: '2027-01-31', closesAt: '2027-01-31T23:30:00.000Z' }
}

/** @param {string[]} requests */
const pathsOf = (requests) => requests.map((url) => new URL(url).pathname)

describe(readActivityWindows, () => {
  test('reads the summary log upload and PRN issuing windows of an accredited year', async ({
    msw
  }) => {
    answersSummaryLogUploadWindow(msw)
    answersPrnIssuingWindow(msw)

    await expect(
      readActivityWindows({
        keys,
        registration: accredited,
        year,
        ...session()
      })
    ).resolves.toStrictEqual({
      summaryLogUploads: open('2027-02-27'),
      prnIssuing: prnIssuingOpen
    })
  })

  test('reads each window once', async ({ msw }) => {
    const uploads = answersSummaryLogUploadWindow(msw)
    const prns = answersPrnIssuingWindow(msw)

    await readActivityWindows({
      keys,
      registration: accredited,
      year,
      ...session()
    })

    expect(pathsOf(uploads)).toStrictEqual([
      '/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/summary-log-upload-window'
    ])
    expect(pathsOf(prns)).toStrictEqual([
      '/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/packaging-recycling-notes/issuing-window'
    ])
  })

  test('reads only the summary log upload window of a registered-only year', async ({
    msw
  }) => {
    const uploads = answersSummaryLogUploadWindow(msw)
    const prns = answersPrnIssuingWindow(msw)

    await expect(
      readActivityWindows({
        keys,
        registration: registeredOnly,
        year,
        ...session()
      })
    ).resolves.toStrictEqual({
      summaryLogUploads: open('2027-02-27'),
      prnIssuing: null
    })
    expect(pathsOf(uploads)).toStrictEqual([
      '/organisations/500001/registrations/R26ER5001180114PL/summary-log-upload-windows/2026'
    ])
    expect(prns).toStrictEqual([])
  })

  test('reads no window for a year the registration has no standing in', async ({
    msw
  }) => {
    const uploads = answersSummaryLogUploadWindow(msw)
    const prns = answersPrnIssuingWindow(msw)

    await expect(
      readActivityWindows({
        keys,
        registration: accredited,
        year: toYear(2030),
        ...session()
      })
    ).resolves.toStrictEqual(NO_ACTIVITY_WINDOWS)
    expect([...uploads, ...prns]).toStrictEqual([])
  })

  test('reads no summary log upload window for a session that does not read them', async ({
    msw
  }) => {
    const uploads = answersSummaryLogUploadWindow(msw)
    answersPrnIssuingWindow(msw)

    await expect(
      readActivityWindows({
        keys,
        registration: accredited,
        year,
        ...session(),
        readsSummaryLogUploads: false
      })
    ).resolves.toStrictEqual({
      summaryLogUploads: null,
      prnIssuing: prnIssuingOpen
    })
    expect(uploads).toStrictEqual([])
  })

  test('leaves a summary log upload window it cannot read as none', async ({
    msw
  }) => {
    answersPrnIssuingWindow(msw)
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/summary-log-upload-window`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    await expect(
      readActivityWindows({
        keys,
        registration: accredited,
        year,
        ...session()
      })
    ).resolves.toStrictEqual({
      summaryLogUploads: null,
      prnIssuing: prnIssuingOpen
    })
  })

  test('fails when the PRN issuing window cannot be read', async ({ msw }) => {
    answersSummaryLogUploadWindow(msw)
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/packaging-recycling-notes/issuing-window`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    await expect(
      readActivityWindows({
        keys,
        registration: accredited,
        year,
        ...session()
      })
    ).rejects.toThrow(/500 Internal Server Error/)
  })
})
