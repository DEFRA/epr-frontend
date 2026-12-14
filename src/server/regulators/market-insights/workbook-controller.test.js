import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { serveDownload } from '#server/common/test-helpers/serve-download.js'
import {
  operator,
  regulator,
  regulatorWithoutMarketScope
} from '#server/common/test-helpers/market-insights-fixtures.js'
import { toYear } from '#server/common/helpers/year.js'
import { paths } from '#server/paths.js'
import { it } from '#vite/fixtures/server.js'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'

import { yearPath } from './helpers/year-path.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { HapiServer } from '#server/common/hapi-types.js'
 */

const xlsxContentType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const workbook = 'workbook-bytes'

/**
 * @param {SetupServer} msw
 * @param {{
 *   contentDisposition: string | null,
 *   contentType?: string | null,
 *   status?: number
 * }} answer
 */
const backendStreams = (
  msw,
  { contentDisposition, contentType = xlsxContentType, status = statusCodes.ok }
) =>
  serveDownload(
    msw,
    'http://epr-backend.test/v1/market-insights/*/monthly/*/workbook.xlsx',
    { body: workbook, contentDisposition, contentType, status }
  )

// Each download the pages offer, by the query it asks the backend's workbook
// route with.
const DOWNLOADS = [
  {
    download: 'workbook',
    path: paths.regulators.marketInsightsWorkbook,
    query: '',
    disposition:
      'attachment; filename="market-insights-2026-monthly-2-2026-04-10-090000.xlsx"'
  },
  {
    download: 'unredacted workbook',
    path: paths.regulators.marketInsightsUnredactedWorkbook,
    query: '?unredacted=true',
    disposition:
      'attachment; filename="market-insights-2026-monthly-2-unredacted-2026-04-10-090000.xlsx"'
  }
]

describe.each(DOWNLOADS)(
  'the market insights $download download',
  ({ path, query, disposition }) => {
    /**
     * @param {HapiServer} server
     * @param {typeof regulator} auth
     * @param {string} [url]
     */
    const visit = (server, auth, url = yearPath(path, toYear(2026))) =>
      server.inject({ method: 'GET', url, auth })

    beforeAll(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-04-10T09:00:00.000Z'))
      config.set('featureFlags.regulatorAccess', true)
    })

    afterAll(() => {
      vi.useRealTimers()
      config.set('featureFlags.regulatorAccess', false)
    })

    it('serves the workbook the backend built', async ({ server, msw }) => {
      backendStreams(msw, { contentDisposition: disposition })

      const response = await visit(server, regulator)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.rawPayload.toString()).toBe(workbook)
    })

    // On 10 April, March's returns are due by 20 April, so the workbook stops
    // at February unless the regulator asks for March too.
    it('asks for the months whose returns are all due, by default', async ({
      server,
      msw
    }) => {
      const requests = backendStreams(msw, { contentDisposition: disposition })

      await visit(server, regulator)

      expect(requests).toStrictEqual([
        `http://epr-backend.test/v1/market-insights/2026/monthly/2/workbook.xlsx${query}`
      ])
    })

    it('asks for the month just ended too, when the regulator ticks to include it', async ({
      server,
      msw
    }) => {
      const requests = backendStreams(msw, { contentDisposition: disposition })

      await visit(
        server,
        regulator,
        `${yearPath(path, toYear(2026))}?through=2026-02&include=2026-03`
      )

      expect(requests).toStrictEqual([
        `http://epr-backend.test/v1/market-insights/2026/monthly/3/workbook.xlsx${query}`
      ])
    })

    // A page opened on 20 March offered January 2026 alone as its default, and
    // still names that month when it is used after the 21st.
    it('asks for the months a page named, even after the 21st has passed', async ({
      server,
      msw
    }) => {
      const requests = backendStreams(msw, { contentDisposition: disposition })

      await visit(
        server,
        regulator,
        `${yearPath(path, toYear(2026))}?through=2026-01`
      )

      expect(requests).toStrictEqual([
        `http://epr-backend.test/v1/market-insights/2026/monthly/1/workbook.xlsx${query}`
      ])
    })

    it.for([
      { through: '2026-04', why: 'a month still running' },
      { through: '2025-12', why: 'a month of a year not offered' },
      { through: 'everything', why: 'no month at all' }
    ])(
      'asks for the closed months for $why',
      async ({ through }, { server, msw }) => {
        const requests = backendStreams(msw, {
          contentDisposition: disposition
        })

        await visit(
          server,
          regulator,
          `${yearPath(path, toYear(2026))}?through=${through}`
        )

        expect(requests).toStrictEqual([
          `http://epr-backend.test/v1/market-insights/2026/monthly/2/workbook.xlsx${query}`
        ])
      }
    )

    it('has no workbook for a year not offered, and asks the backend for nothing', async ({
      server,
      msw
    }) => {
      const requests = backendStreams(msw, { contentDisposition: disposition })

      const response = await visit(
        server,
        regulator,
        yearPath(path, toYear(2025))
      )

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(requests).toStrictEqual([])
    })

    it('names the file as the backend named it', async ({ server, msw }) => {
      backendStreams(msw, { contentDisposition: disposition })

      const response = await visit(server, regulator)

      expect(response.headers['content-disposition']).toBe(disposition)
    })

    it('still serves the workbook where the backend named no file', async ({
      server,
      msw
    }) => {
      backendStreams(msw, { contentDisposition: null })

      const response = await visit(server, regulator)

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.headers['content-disposition']).toBeUndefined()
    })

    it('takes the content type from the backend', async ({ server, msw }) => {
      backendStreams(msw, {
        contentDisposition: disposition,
        contentType: 'application/vnd.ms-excel'
      })

      const response = await visit(server, regulator)

      expect(response.headers['content-type']).toBe('application/vnd.ms-excel')
    })

    it('calls it a workbook where the backend named no type', async ({
      server,
      msw
    }) => {
      backendStreams(msw, {
        contentDisposition: disposition,
        contentType: null
      })

      const response = await visit(server, regulator)

      expect(response.headers['content-type']).toContain(xlsxContentType)
    })

    // A refusal reaching the caller as 502 says the gateway broke, which sends
    // whoever reads the logs after the wrong thing.
    it('reports a backend refusal as that status, not as a gateway fault', async ({
      server,
      msw
    }) => {
      backendStreams(msw, {
        contentDisposition: disposition,
        status: statusCodes.notFound
      })

      const response = await visit(server, regulator)

      expect(response.statusCode).toBe(statusCodes.notFound)
    })

    it.for([
      { description: 'an operator', auth: operator },
      {
        description: 'a session the backend granted no market data scope',
        auth: regulatorWithoutMarketScope
      }
    ])(
      'is refused $description, and asks the backend for nothing',
      async ({ auth }, { server, msw }) => {
        const requests = backendStreams(msw, {
          contentDisposition: disposition
        })

        const response = await visit(server, auth)

        expect(response.statusCode).toBe(statusCodes.forbidden)
        expect(requests).toStrictEqual([])
      }
    )
  }
)

// From 1 to 20 February no month of the new year has closed, so the new year's
// page offers the whole of the year just ended by default.
describe('the market insights workbook on the new year page before its first month closes', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-02-10T09:00:00.000Z'))
    config.set('featureFlags.regulatorAccess', true)
  })

  afterAll(() => {
    vi.useRealTimers()
    config.set('featureFlags.regulatorAccess', false)
  })

  it('asks for the whole of the year just ended, by default', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw, { contentDisposition: null })

    await server.inject({
      method: 'GET',
      url: yearPath(paths.regulators.marketInsightsWorkbook, toYear(2027)),
      auth: regulator
    })

    expect(requests).toStrictEqual([
      'http://epr-backend.test/v1/market-insights/2026/monthly/12/workbook.xlsx'
    ])
  })

  it('asks for January of the new year, when the regulator includes it', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw, { contentDisposition: null })

    await server.inject({
      method: 'GET',
      url: `${yearPath(paths.regulators.marketInsightsWorkbook, toYear(2027))}?through=2027-01`,
      auth: regulator
    })

    expect(requests).toStrictEqual([
      'http://epr-backend.test/v1/market-insights/2027/monthly/1/workbook.xlsx'
    ])
  })
})

// A 2027 page opened on 20 February offered the whole of 2026, and still names
// it when it is used after January 2027 closes.
describe('the market insights workbook on the new year page once its first month closes', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-02-21T09:00:00.000Z'))
    config.set('featureFlags.regulatorAccess', true)
  })

  afterAll(() => {
    vi.useRealTimers()
    config.set('featureFlags.regulatorAccess', false)
  })

  it('asks for the year just ended, when the page named it', async ({
    server,
    msw
  }) => {
    const requests = backendStreams(msw, { contentDisposition: null })

    await server.inject({
      method: 'GET',
      url: `${yearPath(paths.regulators.marketInsightsWorkbook, toYear(2027))}?through=2026-12`,
      auth: regulator
    })

    expect(requests).toStrictEqual([
      'http://epr-backend.test/v1/market-insights/2026/monthly/12/workbook.xlsx'
    ])
  })
})
