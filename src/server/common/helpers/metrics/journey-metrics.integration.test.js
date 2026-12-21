import { StorageResolution, Unit } from 'aws-embedded-metrics'
import { describe, expect, vi } from 'vitest'

import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { fetchOrganisation } from '#server/common/helpers/organisations/fetch-organisation.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { submitSummaryLog } from '#server/common/helpers/summary-log/submit-summary-log.js'
import { initiateSummaryLogUpload } from '#server/common/helpers/upload/initiate-summary-log-upload.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { answersIncompleteLoadsCheck } from '#server/common/test-helpers/incomplete-loads-check.js'
import { answersSummaryLogUploadWindow } from '#server/common/test-helpers/summary-log-upload-window.js'
import {
  buildOrganisationView,
  buildRegistrationView
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import {
  asPackagingRecyclingNote,
  asUpdatePrnStatusResponse
} from '#server/common/test-helpers/prn-fixtures.js'
import { fetchPackagingRecyclingNote } from '#server/prns/helpers/fetch-packaging-recycling-note.js'
import { updatePrnStatus } from '#server/prns/helpers/update-prn-status.js'
import { beforeEach, it } from '#vite/fixtures/server.js'
import { answersPrnWindowsOpen } from '#server/common/test-helpers/prn-issuing-window.js'

/**
 * @import { ServerInjectResponse } from '@hapi/hapi'
 */

// Enablement is read once as the metrics module is evaluated, which happens
// somewhere in the server's import graph -- too early for a beforeEach to
// influence. Hoisting puts it ahead of every import in this file.
vi.hoisted(() => {
  process.env.ENABLE_METRICS = 'true'
})

// The only test driving real requests through a real yar session, so the only
// one that catches a lost start marker or a double-firing route. Mocks the
// aws-embedded-metrics sink alone.

vi.mock(import('#server/common/helpers/organisations/fetch-organisation.js'))
vi.mock(
  import('#server/common/helpers/upload/initiate-summary-log-upload.js'),
  () => ({
    initiateSummaryLogUpload: vi.fn().mockResolvedValue({
      uploadUrl: 'http://cdp/upload',
      uploadId: 'cdp-upload-123',
      statusUrl: 'http://cdp/status',
      summaryLogId: '789'
    })
  })
)
vi.mock(
  import('#server/common/helpers/summary-log/submit-summary-log.js'),
  () => ({ submitSummaryLog: vi.fn() })
)
vi.mock(import('#server/prns/helpers/fetch-packaging-recycling-note.js'))
vi.mock(import('#server/prns/helpers/update-prn-status.js'))

const mockPutMetric = vi.fn()
const mockSetDimensions = vi.fn()

vi.mock(import('aws-embedded-metrics'), async (importOriginal) => {
  const original = await importOriginal()

  return {
    ...original,
    createMetricsLogger: () =>
      /** @type {never} */ (
        /** @type {unknown} */ ({
          putMetric: mockPutMetric,
          putDimensions: vi.fn(),
          setDimensions: mockSetDimensions,
          flush: vi.fn()
        })
      )
  }
})

const mockAuth = buildMockAuth({
  backendToken: toBackendToken('test-id-token')
})

/**
 * A real browser resends whatever `Set-Cookie` the previous response carried;
 * `server.inject` does not, so a test chaining two mutating requests on one
 * session must thread the session cookie forward itself or it silently
 * replays the pre-mutation session on the second request.
 * @param {string} cookie
 * @param {ServerInjectResponse} response
 */
const nextSessionCookie = (cookie, response) => {
  const setCookie = response.headers['set-cookie'] ?? []
  const setCookies = Array.isArray(setCookie) ? setCookie : [setCookie]
  const sessionCookie = setCookies
    .filter(/** @returns {c is string} */ (c) => Boolean(c))
    .map((c) => c.split(';')[0])
    .find((c) => c.startsWith('session='))

  if (!sessionCookie) {
    return cookie
  }

  return cookie
    .split('; ')
    .map((c) => (c.startsWith('session=') ? sessionCookie : c))
    .join('; ')
}

describe('journey metrics emit-once, driven through a real session', () => {
  beforeEach(({ msw }) => {
    answersPrnWindowsOpen(msw)
    vi.clearAllMocks()
  })

  describe('summary log upload journey (success page re-renders on every poll)', () => {
    const organisationNumber = toOrganisationNumber('500118')
    const registrationNumber = toRegistrationNumber('R26ER5001180041PL')
    const operatorAuth = buildMockAuth({
      backendToken: toBackendToken('test-id-token')
    })
    const summaryLogId = '789'
    const uploadUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/2026/summary-logs/upload`
    const submitUrl = `/organisations/${organisationNumber}/registrations/${registrationNumber}/summary-logs/${summaryLogId}/submit`

    beforeEach(({ msw }) => {
      answersIncompleteLoadsCheck(msw)
      answersSummaryLogUploadWindow(msw)
      vi.mocked(fetchOrganisation).mockResolvedValue(
        buildOrganisationView({
          organisationNumber,
          registrations: {
            [registrationNumber]: buildRegistrationView({ accreditations: {} })
          }
        })
      )
      vi.mocked(submitSummaryLog).mockResolvedValue({
        status: 'submitting'
      })
    })

    it('should record one start across repeat visits to the upload page', async ({
      server
    }) => {
      const { cookie } = await getCsrfToken(server, uploadUrl, {
        auth: operatorAuth
      })

      await server.inject({
        method: 'GET',
        url: uploadUrl,
        auth: operatorAuth,
        headers: { cookie }
      })

      expect(mockPutMetric).toHaveBeenCalledTimes(1)
      expect(mockPutMetric).toHaveBeenCalledWith(
        'TransactionStart',
        1,
        Unit.Count,
        StorageResolution.Standard
      )
      expect(mockSetDimensions).toHaveBeenCalledWith(
        { journey: 'UploadSummaryLogStart', year: '2026' },
        false
      )
    })

    it('should record one end across repeat submissions, following the real start', async ({
      server
    }) => {
      const { cookie: startCookie, crumb } = await getCsrfToken(
        server,
        uploadUrl,
        { auth: operatorAuth }
      )

      const firstSubmit = await server.inject({
        method: 'POST',
        url: submitUrl,
        auth: operatorAuth,
        headers: { cookie: startCookie },
        payload: { crumb }
      })
      await server.inject({
        method: 'POST',
        url: submitUrl,
        auth: operatorAuth,
        headers: { cookie: nextSessionCookie(startCookie, firstSubmit) },
        payload: { crumb }
      })

      const endCalls = mockPutMetric.mock.calls.filter(
        ([metricName]) => metricName === 'TransactionEnd'
      )
      expect(endCalls).toHaveLength(1)
      expect(mockSetDimensions).toHaveBeenCalledWith(
        { journey: 'UploadSummaryLogEnd', year: '2026' },
        false
      )
    })

    it('should start a fresh attempt once the previous one has ended', async ({
      server
    }) => {
      const { cookie: startCookie, crumb } = await getCsrfToken(
        server,
        uploadUrl,
        { auth: operatorAuth }
      )

      const submitResponse = await server.inject({
        method: 'POST',
        url: submitUrl,
        auth: operatorAuth,
        headers: { cookie: startCookie },
        payload: { crumb }
      })
      await server.inject({
        method: 'GET',
        url: uploadUrl,
        auth: operatorAuth,
        headers: { cookie: nextSessionCookie(startCookie, submitResponse) }
      })

      const startCalls = mockPutMetric.mock.calls.filter(
        ([metricName]) => metricName === 'TransactionStart'
      )
      expect(startCalls).toHaveLength(2)
    })

    it('should record the end in the year of the upload submitted, with another year open in the same session', async ({
      server
    }) => {
      vi.mocked(initiateSummaryLogUpload)
        .mockResolvedValueOnce({
          uploadUrl: 'http://cdp/upload',
          uploadId: 'cdp-upload-123',
          statusUrl: 'http://cdp/status',
          summaryLogId
        })
        .mockResolvedValueOnce({
          uploadUrl: 'http://cdp/upload',
          uploadId: 'cdp-upload-124',
          statusUrl: 'http://cdp/status',
          summaryLogId: '790'
        })
      const { cookie: startCookie, crumb } = await getCsrfToken(
        server,
        uploadUrl,
        { auth: operatorAuth }
      )
      const laterYearStart = await server.inject({
        method: 'GET',
        url: uploadUrl.replace('/2026/', '/2027/'),
        auth: operatorAuth,
        headers: { cookie: startCookie }
      })

      await server.inject({
        method: 'POST',
        url: submitUrl,
        auth: operatorAuth,
        headers: { cookie: nextSessionCookie(startCookie, laterYearStart) },
        payload: { crumb }
      })

      expect(mockSetDimensions.mock.calls).toStrictEqual([
        [{ journey: 'UploadSummaryLogStart', year: '2026' }, false],
        [{ journey: 'UploadSummaryLogStart', year: '2027' }, false],
        [{ journey: 'UploadSummaryLogEnd', year: '2026' }, false]
      ])
    })
  })

  describe('delete a PRN journey (redirect-ended, no confirmation page)', () => {
    const prnId = 'prn-789'
    const deleteUrl = `/organisations/500123/registrations/R26EN0000000001PL/accreditations/2026/packaging-recycling-notes/${prnId}/delete`

    beforeEach(() => {
      vi.mocked(fetchOrganisation).mockResolvedValue(
        buildOrganisationView({ name: 'Reprocessor Organisation' })
      )
      vi.mocked(fetchPackagingRecyclingNote).mockResolvedValue(
        asPackagingRecyclingNote({
          id: prnId,
          tonnage: 100,
          material: 'plastic',
          status: 'awaiting_authorisation',
          issuedToOrganisation: 'Test Producer Ltd',
          createdAt: '2026-01-15T10:00:00Z'
        })
      )
      vi.mocked(updatePrnStatus).mockResolvedValue(
        asUpdatePrnStatusResponse({ id: prnId, status: 'deleted' })
      )
    })

    it('should record one start across repeat visits to the delete confirmation page', async ({
      server
    }) => {
      const { cookie } = await getCsrfToken(server, deleteUrl, {
        auth: mockAuth
      })

      await server.inject({
        method: 'GET',
        url: deleteUrl,
        auth: mockAuth,
        headers: { cookie }
      })

      expect(mockPutMetric).toHaveBeenCalledTimes(1)
      expect(mockSetDimensions).toHaveBeenCalledWith(
        { journey: 'DeletePRNStart', year: '2026' },
        false
      )
    })

    it('should record one end across repeat delete submissions, following the real start', async ({
      server
    }) => {
      const { cookie: startCookie, crumb } = await getCsrfToken(
        server,
        deleteUrl,
        { auth: mockAuth }
      )

      const firstDelete = await server.inject({
        method: 'POST',
        url: deleteUrl,
        auth: mockAuth,
        headers: { cookie: startCookie },
        payload: { crumb }
      })
      await server.inject({
        method: 'POST',
        url: deleteUrl,
        auth: mockAuth,
        headers: { cookie: nextSessionCookie(startCookie, firstDelete) },
        payload: { crumb }
      })

      const endCalls = mockPutMetric.mock.calls.filter(
        ([metricName]) => metricName === 'TransactionEnd'
      )
      expect(endCalls).toHaveLength(1)
      expect(mockSetDimensions).toHaveBeenCalledWith(
        { journey: 'DeletePRNEnd', year: '2026' },
        false
      )
    })
  })
})
