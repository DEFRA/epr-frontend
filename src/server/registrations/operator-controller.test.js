import { config } from '#config/config.js'
import { SCOPES } from '#server/auth/scopes.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import { asHtml } from '#server/common/test-helpers/dom.js'
import {
  toCalendarDate,
  utcCalendarDate
} from '#server/common/helpers/calendar-date.js'
import { formatDate } from '#server/common/helpers/format-date.js'
import { formatTime, UK_TIME_ZONE } from '#server/common/helpers/format-time.js'
import { answersPrnIssuingWindow } from '#server/common/test-helpers/prn-issuing-window.js'
import {
  answersDecemberWasteDeclarationWindow,
  prnWindowClosesAt
} from '#server/common/test-helpers/december-waste-declaration-window.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { answersSummaryLogUploadWindow } from '#server/common/test-helpers/summary-log-upload-window.js'
import { it } from '#vite/fixtures/server.js'
import {
  getByRole,
  getByText,
  queryAllByRole,
  queryByRole,
  queryByTestId,
  queryByText
} from '@testing-library/dom'
import { JSDOM } from 'jsdom'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, vi } from 'vitest'

/**
 * @import { DOMWindow } from 'jsdom'
 * @import { SetupServer } from 'msw/node'
 * @import { HapiServer } from '#server/common/hapi-types.js'
 * @import { ActivityWindowStatus } from '#server/common/enums/activity-window-status.js'
 */

const backendUrl = config.get('eprBackendUrl')

const thisYear = new Date().getFullYear()
const year = String(thisYear)

const organisationId = '6507f1f77bcf86cd79943901'
const registrationId = '6507f1f77bcf86cd79943902'
const accreditationId = '6507f1f77bcf86cd79943903'
const registrationNumber = 'R26ER5001180041GL'
const accreditationNumber = 'A26ER5001180114GL'

const registrationPath = `/organisations/500118/registrations/${registrationNumber}`
const accreditationPath = `${registrationPath}/accreditations/${year}`
const registeredOnlyPath = `${registrationPath}/${year}`

/**
 * @param {number} fromYear
 */
const registeredSince = (fromYear) => ({
  current: 'approved',
  timeline: [{ status: 'approved', at: `${fromYear}-01-01T09:00:00.000Z` }]
})

/**
 * Registered-only from 1 January of each year, `fromYear` to this year.
 * @param {number} fromYear
 */
const standingSince = (fromYear) => {
  /** @type {Record<number, Record<string, { standing: string }>>} */
  const byYear = {}
  for (let year = fromYear; year <= thisYear; year++) {
    byYear[year] = { [`${year}-01-01`]: { standing: 'registeredOnly' } }
  }
  return byYear
}

/**
 * @param {string} current
 * @param {ReadonlyArray<string>} statuses
 * @param {number} [forYear]
 */
const accreditationWith = (current, statuses, forYear = thisYear) => ({
  accreditationNumber,
  status: {
    current,
    timeline: statuses.map((status, month) => ({
      status,
      at: `${forYear}-0${month + 1}-01T09:00:00.000Z`
    }))
  }
})

/** @type {Record<string, unknown>} */
const reprocessor = {
  status: registeredSince(thisYear),
  standingByDate: standingSince(thisYear),
  validFrom: `${year}-01-01`,
  material: 'glass_re_melt',
  submittedToRegulator: { code: 'ea' },
  wasteProcessingType: 'reprocessor',
  reprocessingType: 'input',
  site: {
    address: { line1: 'Unit 4 Mill Road', town: 'Leeds', postcode: 'LS1 1AA' }
  },
  accreditations: {
    [year]: {
      accreditationNumber,
      status: {
        current: 'approved',
        timeline: [{ status: 'approved', at: `${year}-01-01T09:00:00.000Z` }]
      }
    }
  }
}

/**
 * @param {Record<string, unknown>} registration
 */
const organisationView = (registration) => ({
  organisationNumber: '500118',
  name: 'Acme Recycling Ltd',
  registrations: { [registrationNumber]: registration }
})

const organisation = {
  id: organisationId,
  orgId: 500118,
  registrations: [
    {
      id: registrationId,
      registrationNumber,
      accreditationId,
      material: 'glass',
      wasteProcessingType: 'reprocessor'
    }
  ],
  accreditations: [
    { id: accreditationId, accreditationNumber, validFrom: `${year}-01-01` }
  ]
}

const operator = buildMockAuth({ linkedOrganisationId: organisationId })

/** The header offers Home only to an operator whose session names their organisation. */
const operatorWithHome = buildMockAuth({
  linkedOrganisationId: organisationId,
  linkedOrganisationNumber: toOrganisationNumber('500118')
})

/**
 * @param {SetupServer} msw
 * @param {{
 *   registration?: Record<string, unknown>,
 *   forYear?: string,
 *   balances?: () => Response,
 *   ids?: () => Response,
 *   eligibility?: Record<string, unknown>,
 *   issuingWindow?: ActivityWindowStatus,
 *   declarationWindow?: ActivityWindowStatus
 * }} [answers]
 */
const backendHolds = (
  msw,
  {
    registration = reprocessor,
    forYear = year,
    balances = () =>
      HttpResponse.json({
        [accreditationNumber]: { amount: 1500, availableAmount: 1234.5 }
      }),
    ids = () => HttpResponse.json(organisation),
    eligibility = { mode: 'pool' },
    issuingWindow = ACTIVITY_WINDOW_STATUS.OPEN,
    declarationWindow = ACTIVITY_WINDOW_STATUS.CLOSED
  } = {}
) => {
  answersSummaryLogUploadWindow(msw, {
    to: toCalendarDate(`${thisYear + 1}-02-27`)
  })
  answersPrnIssuingWindow(msw, {
    status: issuingWindow,
    to: toCalendarDate(`${thisYear + 1}-01-31`)
  })
  answersDecemberWasteDeclarationWindow(msw, { status: declarationWindow })
  msw.use(
    http.get(`${backendUrl}/organisations/500118/years`, () =>
      HttpResponse.json({ years: [thisYear] })
    ),
    http.get(`${backendUrl}/organisations/500118`, () =>
      HttpResponse.json(organisationView(registration))
    ),
    http.get(
      `${backendUrl}/organisations/500118/waste-balances/${forYear}`,
      balances
    ),
    http.get(`${backendUrl}/v1/organisations/${organisationId}`, ids),
    http.get(
      `${backendUrl}${registrationPath}/accreditations/${forYear}/packaging-recycling-notes/december-prn-eligibility`,
      () => HttpResponse.json(eligibility)
    )
  )
}

/**
 * @param {HapiServer} server
 * @param {{ url?: string, auth?: ReturnType<typeof buildMockAuth> }} [options]
 */
const visit = async (
  server,
  { url = accreditationPath, auth = operator } = {}
) => {
  const response = await server.inject({ method: 'GET', url, auth })
  const { document } = new JSDOM(asHtml(response.result)).window

  return {
    statusCode: response.statusCode,
    body: document.body,
    title: document.title,
    location: response.headers.location
  }
}

/**
 * @param {InstanceType<DOMWindow['HTMLElement']>} body
 * @param {string | RegExp} name
 */
const hrefOf = (body, name) =>
  getByRole(body, 'link', { name }).getAttribute('href')

const configuredWs2BaseUrl = config.get('regAccred.baseUrl')

const pointAtWs2 = () => {
  config.set('regAccred.baseUrl', 'https://ws2.example')
}

const restoreTheWs2BaseUrl = () => {
  config.set('regAccred.baseUrl', configuredWs2BaseUrl)
}

describe("the operator's registration page for a year", () => {
  beforeEach(pointAtWs2)

  afterEach(restoreTheWs2BaseUrl)

  it("shows the year's accreditation and the site and material", async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { statusCode, body } = await visit(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(getByRole(body, 'heading', { level: 1 }).textContent).toContain(
      'Glass remelt'
    )
    expect(body.textContent).toContain('Unit 4 Mill Road')
    expect(body.textContent).toContain(registrationNumber)
    expect(body.textContent).toContain(accreditationNumber)
  })

  it('shows the year in the address in the heading and page title', async ({
    server,
    msw
  }) => {
    const lastYear = String(thisYear - 1)
    backendHolds(msw, {
      forYear: lastYear,
      registration: {
        ...reprocessor,
        status: registeredSince(thisYear - 1),
        standingByDate: standingSince(thisYear - 1),
        accreditations: {
          [lastYear]: accreditationWith('approved', ['approved'], thisYear - 1)
        }
      }
    })

    const { statusCode, body, title } = await visit(server, {
      url: `${registrationPath}/accreditations/${lastYear}`
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(getByRole(body, 'heading', { level: 1 }).textContent).toContain(
      lastYear
    )
    expect(title).toBe(
      `Unit 4 Mill Road: Glass remelt (${lastYear}) | Record reprocessed or exported packaging waste`
    )
  })

  it.for([
    { operator: 'a reprocessor', wasteProcessingType: 'reprocessor', tab: '' },
    {
      operator: 'an exporter',
      wasteProcessingType: 'exporter',
      tab: '/exporting'
    }
  ])(
    'sends $operator back to the organisation home for the year in the address, not the latest',
    async ({ wasteProcessingType, tab }, { server, msw }) => {
      const lastYear = String(thisYear - 1)
      backendHolds(msw, {
        forYear: lastYear,
        registration: {
          ...reprocessor,
          wasteProcessingType,
          status: registeredSince(thisYear - 1),
          standingByDate: standingSince(thisYear - 1),
          accreditations: {
            [lastYear]: accreditationWith(
              'approved',
              ['approved'],
              thisYear - 1
            )
          }
        }
      })

      const { body } = await visit(server, {
        url: `${registrationPath}/accreditations/${lastYear}`
      })

      expect(body.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
        `/organisations/500118/${lastYear}${tab}`
      )
    }
  )

  it('leads Back to a page the operator can use when the registration was not approved in the accreditation year', async ({
    server,
    msw
  }) => {
    const lastYear = String(thisYear - 1)
    backendHolds(msw, {
      forYear: lastYear,
      registration: {
        ...reprocessor,
        accreditations: {
          [lastYear]: accreditationWith('approved', ['approved'], thisYear - 1)
        }
      }
    })

    const { body } = await visit(server, {
      url: `${registrationPath}/accreditations/${lastYear}`
    })
    const back = body.querySelector('.govuk-back-link')?.getAttribute('href')
    const { statusCode, location } = await visit(server, { url: back })

    expect(back).toBe(`/organisations/500118/${lastYear}`)
    expect(statusCode).toBe(statusCodes.found)
    expect(location).toBe(`/organisations/500118/${year}`)
  })

  it.for([
    { page: 'an accreditation page', path: 'accreditations' },
    { page: 'a registered-only page', path: 'registered-only-periods' }
  ])(
    'leads header Home off $page not found for a year the organisation does not hold',
    async ({ path }, { server, msw }) => {
      const unheldYear = String(thisYear + 2)
      backendHolds(msw)

      const notFound = await visit(server, {
        url: `${registrationPath}/${path}/${unheldYear}`,
        auth: operatorWithHome
      })
      const home = hrefOf(notFound.body, 'Home')
      const { statusCode, location } = await visit(server, { url: home })

      expect(notFound.statusCode).toBe(statusCodes.notFound)
      expect(home).toBe(`/organisations/500118/${unheldYear}`)
      expect(statusCode).toBe(statusCodes.found)
      expect(location).toBe(`/organisations/500118/${year}`)
    }
  )

  it("shows the year's balance", async ({ server, msw }) => {
    backendHolds(msw)

    const { body } = await visit(server)

    expect(queryByTestId(body, 'waste-balance-amount')?.textContent).toContain(
      '1,234.50'
    )
  })

  it('names an unknown site where the address has no first line', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        site: { address: { fullAddress: 'North Road, Leeds' } }
      }
    })

    const { body } = await visit(server)

    expect(body.textContent).toContain('Unknown site')
  })

  it('names every link by number', async ({ server, msw }) => {
    backendHolds(msw)

    const { body } = await visit(server)

    expect(body.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `/organisations/500118/${year}`
    )
    expect(hrefOf(body, 'Upload your summary log')).toBe(
      `${accreditationPath}/summary-logs/upload`
    )
    expect(hrefOf(body, 'Manage reports')).toBe(
      `${registrationPath}/reports/${year}`
    )
    expect(hrefOf(body, 'Create new PRN')).toBe(
      `${accreditationPath}/packaging-recycling-notes/create`
    )
    expect(hrefOf(body, 'Manage PRNs')).toBe(
      `${accreditationPath}/packaging-recycling-notes`
    )
  })

  it('keeps Welsh and the year on the summary log upload link', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { body } = await visit(server, { url: `/cy${accreditationPath}` })

    expect(hrefOf(body, 'Upload your summary log')).toBe(
      `/cy${accreditationPath}/summary-logs/upload`
    )
  })

  it("sends an exporter back to the organisation's exporting tab", async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: { ...reprocessor, wasteProcessingType: 'exporter' }
    })

    const { body } = await visit(server)

    expect(body.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `/organisations/500118/${year}/exporting`
    )
    expect(hrefOf(body, 'Create new PERN')).toBe(
      `${accreditationPath}/packaging-recycling-notes/create`
    )
  })

  it('keeps a Welsh reader in Welsh on the way back', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { body } = await visit(server, { url: `/cy${accreditationPath}` })

    expect(body.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `/cy/organisations/500118/${year}`
    )
  })

  it('offers a session holding no write scope only the lists', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { body } = await visit(server, {
      auth: buildMockAuth({ linkedOrganisationId: organisationId, scope: [] })
    })

    expect(hrefOf(body, 'View PRNs')).toBe(
      `${accreditationPath}/packaging-recycling-notes`
    )
    expect(hrefOf(body, 'View reports')).toBe(
      `${registrationPath}/reports/${year}`
    )
    expect(queryByRole(body, 'link', { name: 'Create new PRN' })).toBeNull()
  })

  it('renders without a balance where the balance could not be read', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      balances: () =>
        new HttpResponse(null, { status: statusCodes.internalServerError })
    })

    const { statusCode, body } = await visit(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(body.textContent).not.toContain('1,234.50')
  })

  it('splits the balance into its December portions while the pool is open', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      eligibility: { mode: 'pool' },
      declarationWindow: ACTIVITY_WINDOW_STATUS.OPEN
    })

    const { body } = await visit(server)

    expect(queryByTestId(body, 'waste-balance-amount')).toBeNull()
  })

  it('shows no accreditation, balance or notes once the accreditation is cancelled', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        accreditations: {
          [year]: {
            accreditationNumber,
            status: {
              current: 'cancelled',
              timeline: [
                { status: 'approved', at: `${year}-01-01T09:00:00.000Z` },
                { status: 'cancelled', at: `${year}-03-01T09:00:00.000Z` }
              ]
            }
          }
        }
      }
    })

    const { statusCode, body } = await visit(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(body.textContent).not.toContain(accreditationNumber)
    expect(queryByTestId(body, 'waste-balance-amount')).toBeNull()
    expect(queryByRole(body, 'link', { name: 'Create new PRN' })).toBeNull()
  })

  it('uploads the summary log as registered-only once the accreditation is cancelled', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        accreditations: {
          [year]: accreditationWith('cancelled', ['approved', 'cancelled'])
        }
      }
    })

    const { body } = await visit(server)

    expect(hrefOf(body, 'Upload your summary log')).toBe(
      `${registeredOnlyPath}/summary-logs/upload`
    )
  })

  it('is not found for an organisation number the backend does not know', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    msw.use(
      http.get(
        `${backendUrl}/organisations/500999`,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    const { statusCode } = await visit(server, {
      url: `/organisations/500999/registrations/${registrationNumber}/accreditations/${year}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it('is not found for a registration number the organisation does not hold', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { statusCode } = await visit(server, {
      url: `/organisations/500118/registrations/R99XX/accreditations/${year}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it('is not found for a year the registration holds no accreditation for', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { statusCode } = await visit(server, {
      url: `${registrationPath}/accreditations/${thisYear - 1}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it.for([
    { name: 'a value that is not a year', segment: 'abcd' },
    { name: 'a year with five digits', segment: `0${thisYear}` },
    { name: 'a year with a decimal point', segment: `${thisYear}.0` },
    { name: 'a year with a plus sign', segment: `+${thisYear}` },
    { name: 'a year before the service answers for', segment: '2023' }
  ])(
    'is not found for $name, without asking the backend',
    async ({ segment }, { server, msw }) => {
      backendHolds(msw)
      /** @type {string[]} */
      const backendRequests = []
      msw.events.on('request:start', ({ request }) => {
        if (request.url.startsWith(backendUrl)) {
          backendRequests.push(request.url)
        }
      })

      const { statusCode } = await visit(server, {
        url: `${registrationPath}/accreditations/${segment}`
      })

      expect(statusCode).toBe(statusCodes.notFound)
      expect(backendRequests).toStrictEqual([])
    }
  )

  it('fails where the ids for the reapply link could not be looked up', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      ids: () =>
        new HttpResponse(null, { status: statusCodes.internalServerError })
    })

    const { statusCode } = await visit(server)

    expect(statusCode).toBe(statusCodes.internalServerError)
  })

  it('is not found where the numbers resolve to no ids', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      ids: () => HttpResponse.json({ ...organisation, registrations: [] })
    })

    const { statusCode } = await visit(server)

    expect(statusCode).toBe(statusCodes.notFound)
  })
})

/** @type {Record<string, unknown>} */
const registeredOnly = { ...reprocessor, accreditations: {} }

describe("the operator's registered-only page for a year", () => {
  beforeEach(pointAtWs2)

  afterEach(restoreTheWs2BaseUrl)

  it('shows a registered-only operator their registration', async ({
    server,
    msw
  }) => {
    backendHolds(msw, { registration: registeredOnly })

    const { statusCode, body } = await visit(server, {
      url: registeredOnlyPath
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(
      getByRole(body, 'heading', { level: 1, name: /Glass remelt/ })
    ).toBeDefined()
    expect(getByText(body, registrationNumber)).toBeDefined()
  })

  it('shows the year in the address in the heading and page title', async ({
    server,
    msw
  }) => {
    const lastYear = String(thisYear - 1)
    backendHolds(msw, {
      registration: {
        ...registeredOnly,
        status: registeredSince(thisYear - 1),
        standingByDate: standingSince(thisYear - 1)
      }
    })

    const { body, title } = await visit(server, {
      url: `${registrationPath}/${lastYear}`
    })

    expect(getByRole(body, 'heading', { level: 1 }).textContent).toContain(
      lastYear
    )
    expect(title).toContain(lastYear)
  })

  it('sends the operator back to the organisation home for the year in the address, not the latest', async ({
    server,
    msw
  }) => {
    const lastYear = String(thisYear - 1)
    backendHolds(msw, {
      registration: {
        ...registeredOnly,
        status: registeredSince(thisYear - 1),
        standingByDate: standingSince(thisYear - 1)
      }
    })

    const { body } = await visit(server, {
      url: `${registrationPath}/${lastYear}`
    })

    expect(body.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `/organisations/500118/${lastYear}`
    )
  })

  it.for(['created', 'rejected', 'cancelled'])(
    'shows the registered-only page for a year whose accreditation is %s',
    async (current, { server, msw }) => {
      backendHolds(msw, {
        registration: {
          ...reprocessor,
          accreditations: {
            [year]: accreditationWith(current, ['created', current])
          }
        }
      })

      const { statusCode, body } = await visit(server, {
        url: registeredOnlyPath
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(queryByText(body, accreditationNumber)).toBeNull()
      expect(
        queryByRole(body, 'link', {
          name: `apply for ${thisYear + 1} accreditation`
        })
      ).toBeNull()
    }
  )

  it('shows a registered-only operator no accreditation, balance or notes', async ({
    server,
    msw
  }) => {
    backendHolds(msw, { registration: registeredOnly })

    const { body } = await visit(server, { url: registeredOnlyPath })

    expect(queryByText(body, accreditationNumber)).toBeNull()
    expect(queryByTestId(body, 'waste-balance-amount')).toBeNull()
    expect(queryByRole(body, 'link', { name: 'Create new PRN' })).toBeNull()
  })

  it('names every link by number', async ({ server, msw }) => {
    backendHolds(msw, { registration: registeredOnly })

    const { body } = await visit(server, {
      url: registeredOnlyPath,
      auth: buildMockAuth({
        linkedOrganisationId: organisationId,
        scope: [SCOPES.organisationLinkedWrite]
      })
    })

    expect(body.querySelector('.govuk-back-link')?.getAttribute('href')).toBe(
      `/organisations/500118/${year}`
    )
    expect(hrefOf(body, 'Upload your summary log')).toBe(
      `${registeredOnlyPath}/summary-logs/upload`
    )
    expect(hrefOf(body, 'Manage reports')).toBe(
      `${registrationPath}/reports/${year}`
    )
  })

  it('offers a registered-only operator no reapply link', async ({
    server,
    msw
  }) => {
    backendHolds(msw, { registration: registeredOnly })

    const { body } = await visit(server, { url: registeredOnlyPath })

    expect(
      queryByRole(body, 'link', {
        name: `apply for ${thisYear + 1} accreditation`
      })
    ).toBeNull()
  })

  it('reads no ids, balance or December eligibility for a registered-only operator', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: registeredOnly,
      ids: () =>
        new HttpResponse(null, { status: statusCodes.internalServerError }),
      balances: () =>
        new HttpResponse(null, { status: statusCodes.internalServerError })
    })

    const { statusCode } = await visit(server, { url: registeredOnlyPath })

    expect(statusCode).toBe(statusCodes.ok)
  })

  it.for([
    { current: 'approved', statuses: ['created', 'approved'] },
    { current: 'suspended', statuses: ['created', 'approved', 'suspended'] }
  ])(
    'sends an operator whose accreditation for the year is $current to it',
    async ({ current, statuses }, { server, msw }) => {
      backendHolds(msw, {
        registration: {
          ...reprocessor,
          accreditations: { [year]: accreditationWith(current, statuses) }
        }
      })

      const response = await server.inject({
        method: 'GET',
        url: registeredOnlyPath,
        auth: operator
      })

      expect(response.statusCode).toBe(statusCodes.found)
      expect(response.headers.location).toBe(accreditationPath)
    }
  )

  it('sends an operator to an approved accreditation whose year is still to come', async ({
    server,
    msw
  }) => {
    const nextYear = thisYear + 1
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        accreditations: {
          [nextYear]: accreditationWith('approved', ['approved'], thisYear)
        }
      }
    })

    const response = await server.inject({
      method: 'GET',
      url: `${registrationPath}/${nextYear}`,
      auth: operator
    })

    expect(response.headers.location).toBe(
      `${registrationPath}/accreditations/${nextYear}`
    )
  })

  it('keeps a Welsh reader in Welsh', async ({ server, msw }) => {
    backendHolds(msw)

    const response = await server.inject({
      method: 'GET',
      url: `/cy${registeredOnlyPath}`,
      auth: operator
    })

    expect(response.headers.location).toBe(`/cy${accreditationPath}`)
  })

  it('keeps the query string', async ({ server, msw }) => {
    backendHolds(msw)

    const response = await server.inject({
      method: 'GET',
      url: `${registeredOnlyPath}?from=dashboard`,
      auth: operator
    })

    expect(response.headers.location).toBe(
      `${accreditationPath}?from=dashboard`
    )
  })

  it.for([
    {
      name: 'a year it was neither registered nor accredited in',
      segment: String(thisYear - 1)
    },
    {
      name: 'a year still to come it is not accredited in',
      segment: String(thisYear + 1)
    },
    { name: 'a value that is not a year', segment: 'abcd' },
    { name: 'a year with five digits', segment: `0${thisYear}` },
    { name: 'a year with a decimal point', segment: `${thisYear}.0` },
    { name: 'a year with a plus sign', segment: `+${thisYear}` }
  ])('is not found for $name', async ({ segment }, { server, msw }) => {
    backendHolds(msw, { registration: registeredOnly })

    const { statusCode } = await visit(server, {
      url: `${registrationPath}/${segment}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it('is not found for an organisation number the backend does not know', async ({
    server,
    msw
  }) => {
    msw.use(
      http.get(
        `${backendUrl}/organisations/500999`,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    const { statusCode } = await visit(server, {
      url: `/organisations/500999/registrations/${registrationNumber}/${year}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it('is not found for a registration number the organisation does not hold', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { statusCode } = await visit(server, {
      url: `/organisations/500118/registrations/R99XX/${year}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })
})

describe("the operator's registration page with no year", () => {
  it('sends an operator accredited in their latest registered year to its accreditation', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        status: registeredSince(thisYear - 1),
        standingByDate: standingSince(thisYear - 1),
        accreditations: {
          [thisYear - 1]: accreditationWith(
            'approved',
            ['approved'],
            thisYear - 1
          ),
          [year]: accreditationWith('approved', ['approved'])
        }
      }
    })

    const response = await server.inject({
      method: 'GET',
      url: registrationPath,
      auth: operator
    })

    expect(response.statusCode).toBe(statusCodes.found)
    expect(response.headers.location).toBe(accreditationPath)
  })

  it('sends an operator registered-only in their latest registered year to its page', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        status: registeredSince(thisYear - 1),
        standingByDate: standingSince(thisYear - 1),
        accreditations: {
          [thisYear - 1]: accreditationWith(
            'approved',
            ['approved'],
            thisYear - 1
          )
        }
      }
    })

    const response = await server.inject({
      method: 'GET',
      url: registrationPath,
      auth: operator
    })

    expect(response.statusCode).toBe(statusCodes.found)
    expect(response.headers.location).toBe(registeredOnlyPath)
  })

  it('keeps a Welsh reader in Welsh', async ({ server, msw }) => {
    backendHolds(msw)

    const response = await server.inject({
      method: 'GET',
      url: `/cy${registrationPath}`,
      auth: operator
    })

    expect(response.headers.location).toBe(`/cy${accreditationPath}`)
  })

  it('keeps the query string', async ({ server, msw }) => {
    backendHolds(msw)

    const response = await server.inject({
      method: 'GET',
      url: `${registrationPath}?from=dashboard`,
      auth: operator
    })

    expect(response.headers.location).toBe(
      `${accreditationPath}?from=dashboard`
    )
  })

  it('sends an operator whose accreditation is cancelled to the registered-only page for its year', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        accreditations: {
          [year]: accreditationWith('cancelled', ['approved', 'cancelled'])
        }
      }
    })

    const response = await server.inject({
      method: 'GET',
      url: registrationPath,
      auth: operator
    })

    expect(response.headers.location).toBe(registeredOnlyPath)
  })

  it.for(
    /** @type {const} */ ([
      ['a registered-only', {}],
      ['an accredited', { [year]: accreditationWith('approved', ['approved']) }]
    ])
  )(
    'shows the year it sends %s operator to in the heading and page title',
    async ([, accreditations], { server, msw }) => {
      backendHolds(msw, { registration: { ...reprocessor, accreditations } })

      const { location } = await visit(server, { url: registrationPath })
      const { body, title } = await visit(server, { url: String(location) })

      expect(getByRole(body, 'heading', { level: 1 }).textContent).toContain(
        year
      )
      expect(title).toContain(year)
    }
  )

  it('sends an operator whose registration is still to start to the current year', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...registeredOnly,
        status: registeredSince(thisYear + 1),
        standingByDate: standingSince(thisYear + 1)
      }
    })

    const response = await server.inject({
      method: 'GET',
      url: registrationPath,
      auth: operator
    })

    expect(response.statusCode).toBe(statusCodes.found)
    expect(response.headers.location).toBe(registeredOnlyPath)
  })

  it('is not found for an organisation number the backend does not know', async ({
    server,
    msw
  }) => {
    msw.use(
      http.get(
        `${backendUrl}/organisations/500999`,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    const { statusCode } = await visit(server, {
      url: `/organisations/500999/registrations/${registrationNumber}`
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })

  it('is not found for a registration number the organisation does not hold', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { statusCode } = await visit(server, {
      url: '/organisations/500118/registrations/R99XX'
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })
})

describe('registration and accreditation box', () => {
  const configuredShowFrom = config.get('regAccred.manageLinkShowFrom')
  const nextYearsApplyLink = `apply for ${thisYear + 1} accreditation`
  const nextYearsApplyHref = `https://ws2.example/operator-accreditation/${organisationId}/${registrationId}/glass/${thisYear + 1}`
  const manageLink = 'Manage your registration and accreditation'
  const notYetAvailable =
    'Registration and accreditation management is not yet available.'

  /**
   * @param {InstanceType<DOMWindow['HTMLElement']>} body
   */
  const box = (body) =>
    /** @type {InstanceType<DOMWindow['HTMLElement']>} */ (
      getByRole(body, 'heading', {
        name: 'Registration and accreditation'
      }).closest('.govuk-summary-card')
    )

  const pages = [
    { page: 'accredited', url: accreditationPath, registration: reprocessor },
    {
      page: 'registered-only',
      url: registeredOnlyPath,
      registration: registeredOnly
    }
  ]

  /**
   * @param {string} ukDateTime
   */
  const itIsNow = (ukDateTime) => vi.setSystemTime(new Date(ukDateTime))

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    pointAtWs2()
  })

  afterEach(() => {
    vi.useRealTimers()
    restoreTheWs2BaseUrl()
    config.set('regAccred.manageLinkShowFrom', configuredShowFrom)
  })

  describe('before the switch-over', () => {
    beforeEach(() => {
      config.set('regAccred.manageLinkShowFrom', `${thisYear + 1}-01-01T00:00`)
    })

    it('should offer the apply-for-next-year link on the accredited page outside september to december', async ({
      server,
      msw
    }) => {
      itIsNow(`${year}-08-31T12:00:00Z`)
      backendHolds(msw)

      const { body } = await visit(server)

      expect(hrefOf(body, nextYearsApplyLink)).toBe(nextYearsApplyHref)
    })

    it('should say management is not yet available on the registered-only page', async ({
      server,
      msw
    }) => {
      itIsNow(`${year}-06-15T12:00:00Z`)
      backendHolds(msw, { registration: registeredOnly })

      const { body } = await visit(server, { url: registeredOnlyPath })

      expect(queryByRole(body, 'link', { name: manageLink })).toBeNull()
      expect(box(body).textContent).toContain(notYetAvailable)
    })

    it('should still offer the apply-for-next-year link when the accreditation is cancelled but the registration is approved', async ({
      server,
      msw
    }) => {
      itIsNow(`${year}-06-15T12:00:00Z`)
      backendHolds(msw, {
        registration: {
          ...reprocessor,
          accreditations: {
            [year]: accreditationWith('cancelled', ['approved', 'cancelled'])
          }
        }
      })

      const { body } = await visit(server)

      expect(hrefOf(body, nextYearsApplyLink)).toBe(nextYearsApplyHref)
    })
  })

  describe('from the switch-over', () => {
    beforeEach(() => {
      config.set('regAccred.manageLinkShowFrom', `${year}-01-01T00:00`)
      itIsNow(`${year}-06-15T12:00:00Z`)
    })

    it.for(pages)(
      'should offer the manage link and contact your regulator alone on the $page page',
      async ({ url, registration }, { server, msw }) => {
        backendHolds(msw, { registration })

        const { body } = await visit(server, { url })

        expect(
          queryAllByRole(box(body), 'link').map((link) => link.textContent)
        ).toStrictEqual([manageLink, 'contact your regulator'])
        expect(box(body).textContent).not.toContain(notYetAvailable)
      }
    )

    it('should link to /manage/{organisation-number}/{registration-number}/{material} on the ws2 base url', async ({
      server,
      msw
    }) => {
      backendHolds(msw)

      const { body } = await visit(server)

      expect(hrefOf(body, manageLink)).toBe(
        `https://ws2.example/manage/500118/${registrationNumber}/glass_re_melt`
      )
    })

    it.for(['cancelled', 'suspended'])(
      'should still offer the manage link when the accreditation is %s but the registration is approved',
      async (status, { server, msw }) => {
        backendHolds(msw, {
          registration: {
            ...reprocessor,
            accreditations: {
              [year]: accreditationWith(status, ['approved', status])
            }
          }
        })

        const { body } = await visit(server)

        expect(getByRole(box(body), 'link', { name: manageLink })).toBeDefined()
      }
    )

    it.for([
      {
        when: 'for a registration that is not approved',
        registration: {
          ...registeredOnly,
          status: {
            current: 'cancelled',
            timeline: [
              { status: 'cancelled', at: `${year}-01-01T09:00:00.000Z` }
            ]
          }
        },
        auth: operator
      },
      {
        when: 'to a session holding no write scope',
        registration: reprocessor,
        auth: buildMockAuth({
          linkedOrganisationId: organisationId,
          scope: []
        })
      }
    ])(
      'should offer only contact your regulator $when',
      async ({ registration, auth }, { server, msw }) => {
        backendHolds(msw, { registration })
        const url =
          registration === reprocessor ? accreditationPath : registeredOnlyPath

        const { statusCode, body } = await visit(server, { url, auth })

        expect(statusCode).toBe(statusCodes.ok)
        expect(
          queryAllByRole(box(body), 'link').map((link) => link.textContent)
        ).toStrictEqual(['contact your regulator'])
        expect(box(body).textContent).not.toContain(notYetAvailable)
      }
    )
  })

  describe('at the switch-over', () => {
    it('should switch over at the configured time of day, e.g. the apply link at 09:04 and the manage link at 09:05 for a 09:05 switch-over', async ({
      server,
      msw
    }) => {
      config.set('regAccred.manageLinkShowFrom', `${year}-07-01T09:05`)
      backendHolds(msw)

      itIsNow(`${year}-07-01T08:04:00Z`)
      const before = await visit(server)
      itIsNow(`${year}-07-01T08:05:00Z`)
      const after = await visit(server)

      expect(hrefOf(before.body, nextYearsApplyLink)).toBe(nextYearsApplyHref)
      expect(queryByRole(before.body, 'link', { name: manageLink })).toBeNull()
      expect(
        getByRole(box(after.body), 'link', { name: manageLink })
      ).toBeDefined()
      expect(
        queryByRole(after.body, 'link', { name: nextYearsApplyLink })
      ).toBeNull()
    })
  })
})

describe('the summary log card', () => {
  const nextYear = String(thisYear + 1)
  const closedText = `The ${year} upload window has closed. You can no longer record packaging waste or adjust data for ${year}.`
  const nextYearText = `All changes or adjustments need to be made in your ${nextYear} summary log now.`

  beforeEach(pointAtWs2)

  afterEach(restoreTheWs2BaseUrl)

  /**
   * @param {Record<string, unknown>} registration
   */
  const standingNextYearAs = (registration, standing) => ({
    ...registration,
    standingByDate: {
      ...standingSince(thisYear),
      [nextYear]: { [`${nextYear}-01-01`]: { standing } }
    }
  })

  it('offers the upload while the window is open', async ({ server, msw }) => {
    backendHolds(msw)

    const { body } = await visit(server)

    expect(hrefOf(body, 'Upload your summary log')).toBe(
      `${accreditationPath}/summary-logs/upload`
    )
    expect(body.textContent).not.toContain(closedText)
  })

  it("says the year's uploads have closed once the window has closed, offering no upload", async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    answersSummaryLogUploadWindow(msw, { status: 'closed' })

    const { body } = await visit(server)

    expect(body.textContent).toContain(closedText)
    expect(
      queryByRole(body, 'link', { name: 'Upload your summary log' })
    ).toBeNull()
  })

  it.for([
    {
      kind: 'accredited',
      registration: {
        ...standingNextYearAs(reprocessor, 'accredited'),
        accreditations: {
          [year]: accreditationWith('approved', ['approved']),
          [nextYear]: accreditationWith('approved', ['approved'], thisYear + 1)
        }
      }
    },
    {
      kind: 'registered-only',
      registration: standingNextYearAs(reprocessor, 'registeredOnly')
    }
  ])(
    "points to next year's summary log once closed, for a registration $kind next year",
    async ({ registration }, { server, msw }) => {
      backendHolds(msw, { registration })
      answersSummaryLogUploadWindow(msw, { status: 'closed' })

      const { body } = await visit(server)

      expect(body.textContent).toContain(nextYearText)
    }
  )

  it("does not point to next year's summary log for a registration with no standing next year", async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    answersSummaryLogUploadWindow(msw, { status: 'closed' })

    const { body } = await visit(server)

    expect(body.textContent).toContain(closedText)
    expect(body.textContent).not.toContain(nextYearText)
  })

  it('shows the rest of the page without the summary log card when the window cannot be read', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    msw.use(
      http.get(
        `${backendUrl}${registrationPath}/accreditations/${year}/summary-log-upload-window`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    const { statusCode, body } = await visit(server)

    expect(statusCode).toBe(statusCodes.ok)
    expect(queryByRole(body, 'heading', { name: 'Summary log' })).toBeNull()
    expect(hrefOf(body, 'Manage reports')).toBe(
      `${registrationPath}/reports/${year}`
    )
    expect(server.loggerMocks.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Failed to read the summary log upload window',
        event: {
          action: 'read_summary_log_upload_window',
          reason: `year=${year} kind=accredited`
        }
      })
    )
  })

  it('shows no summary log card where the backend has no window', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    answersSummaryLogUploadWindow(msw, { found: false })

    const { body } = await visit(server)

    expect(queryByRole(body, 'heading', { name: 'Summary log' })).toBeNull()
  })

  it('shows no summary log card to a session that cannot upload, reading no windows', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    const requests = [
      ...answersSummaryLogUploadWindow(msw),
      ...answersPrnIssuingWindow(msw)
    ]

    const { body } = await visit(server, {
      auth: buildMockAuth({
        linkedOrganisationId: organisationId,
        scope: [SCOPES.organisationRead]
      })
    })

    expect(queryByRole(body, 'heading', { name: 'Summary log' })).toBeNull()
    expect(requests).toStrictEqual([])
  })

  it.for([
    {
      kind: 'accredited',
      registration: reprocessor,
      url: accreditationPath,
      window: `${registrationPath}/accreditations/${year}/summary-log-upload-window`
    },
    {
      kind: 'registered-only',
      registration: registeredOnly,
      url: registeredOnlyPath,
      window: `${registrationPath}/summary-log-upload-windows/${year}`
    }
  ])(
    'reads the window beside the $kind upload address',
    async ({ registration, url, window }, { server, msw }) => {
      backendHolds(msw, { registration })
      const requests = answersSummaryLogUploadWindow(msw)

      await visit(server, { url })

      expect(
        requests.map((request) => new URL(request).pathname)
      ).toStrictEqual([window])
    }
  )
})

describe('the closing-soon banners', () => {
  const prnIssuingWindowPath = `${registrationPath}/accreditations/${year}/packaging-recycling-notes/issuing-window`

  /** @param {number} days */
  const daysFromToday = (days) =>
    toCalendarDate(
      Temporal.PlainDate.from(utcCalendarDate(new Date()))
        .add({ days })
        .toString()
    )

  /** @param {InstanceType<DOMWindow['HTMLElement']>} body */
  const bannersOn = (body) =>
    [
      ...body.querySelectorAll(
        '[data-testid="closing-soon-banner"] .govuk-warning-text__text'
      )
    ].map((banner) => banner.textContent?.replace(/\s+/g, ' ').trim())

  /** @param {string[]} requests */
  const pathsOf = (requests) =>
    requests.map((request) => new URL(request).pathname)

  /** @param {ReturnType<typeof daysFromToday>} lastDay */
  const closingTimeOn = (lastDay) => {
    const closesAt = prnWindowClosesAt(lastDay)
    return `${formatTime(closesAt)} on ${formatDate(closesAt, { timeZone: UK_TIME_ZONE })}`
  }

  it("warns a reprocessor 14 days before the last day that the year's PRN issuing window is closing", async ({
    server,
    msw
  }) => {
    const lastDay = daysFromToday(14)
    backendHolds(msw)
    answersPrnIssuingWindow(msw, { to: lastDay })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([
      `Warning The ${year} PRN issuing window is closing soon. You’ll no longer be able to create and manage PRNs for ${year} from ${closingTimeOn(lastDay)}.`
    ])
  })

  it('names PERNs for an exporter', async ({ server, msw }) => {
    const lastDay = daysFromToday(1)
    backendHolds(msw, {
      registration: { ...reprocessor, wasteProcessingType: 'exporter' }
    })
    answersPrnIssuingWindow(msw, { to: lastDay })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([
      `Warning The ${year} PERN issuing window is closing soon. You’ll no longer be able to create and manage PERNs for ${year} from ${closingTimeOn(lastDay)}.`
    ])
  })

  it('shows no banner 15 days before the last day', async ({ server, msw }) => {
    backendHolds(msw)
    answersPrnIssuingWindow(msw, { to: daysFromToday(15) })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([])
  })

  it('shows no banner once the window has closed', async ({ server, msw }) => {
    backendHolds(msw)
    answersPrnIssuingWindow(msw, {
      status: 'closed',
      to: daysFromToday(-1)
    })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([])
  })

  it('shows no banner to a session that cannot write, though it reads the PRN issuing window', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    const summaryLogRequests = answersSummaryLogUploadWindow(msw)
    const prnRequests = answersPrnIssuingWindow(msw, { to: daysFromToday(1) })

    const { body } = await visit(server, {
      auth: buildMockAuth({
        linkedOrganisationId: organisationId,
        scope: [SCOPES.organisationRead]
      })
    })

    expect(bannersOn(body)).toStrictEqual([])
    expect(summaryLogRequests).toStrictEqual([])
    expect(prnRequests).toHaveLength(1)
  })

  it('fails the page when the PRN issuing window cannot be read', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    msw.use(
      http.get(
        `${backendUrl}${prnIssuingWindowPath}`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    const { statusCode } = await visit(server)

    expect(statusCode).toBe(statusCodes.internalServerError)
  })

  it('reads no PRN issuing window for a registered-only year', async ({
    server,
    msw
  }) => {
    backendHolds(msw, { registration: registeredOnly })
    const requests = answersPrnIssuingWindow(msw, { to: daysFromToday(1) })

    const { body } = await visit(server, { url: registeredOnlyPath })

    expect(bannersOn(body)).toStrictEqual([])
    expect(requests).toStrictEqual([])
  })

  it.for([
    {
      kind: 'accredited',
      registration: reprocessor,
      url: accreditationPath,
      cadence: 'monthly'
    },
    {
      kind: 'registered-only',
      registration: registeredOnly,
      url: registeredOnlyPath,
      cadence: 'quarterly'
    }
  ])(
    "warns a $kind operator 14 days before the last day that the year's summary log upload and $cadence reporting window is closing",
    async ({ registration, url, cadence }, { server, msw }) => {
      const lastDay = daysFromToday(14)
      backendHolds(msw, { registration })
      answersSummaryLogUploadWindow(msw, { to: lastDay })

      const { body } = await visit(server, { url })

      expect(bannersOn(body)).toStrictEqual([
        `Warning The ${year} summary log upload and ${cadence} reporting window is closing soon. You’ll no longer be able to record packaging waste or adjust data, or create and manage reports, for ${year} after ${formatDate(lastDay)}.`
      ])
    }
  )

  it('names the quarterly reporting window on the accreditation page once the accreditation is cancelled', async ({
    server,
    msw
  }) => {
    const lastDay = daysFromToday(14)
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        accreditations: {
          [year]: accreditationWith('cancelled', ['approved', 'cancelled'])
        }
      }
    })
    answersSummaryLogUploadWindow(msw, { to: lastDay })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([
      `Warning The ${year} summary log upload and quarterly reporting window is closing soon. You’ll no longer be able to record packaging waste or adjust data, or create and manage reports, for ${year} after ${formatDate(lastDay)}.`
    ])
  })

  it('shows no banner where the year has neither an active accreditation nor a registration', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        standingByDate: standingSince(thisYear + 1),
        accreditations: { [year]: accreditationWith('created', ['created']) }
      }
    })
    answersSummaryLogUploadWindow(msw, { to: daysFromToday(1) })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([])
  })

  it('shows no summary log banner once its window has closed', async ({
    server,
    msw
  }) => {
    backendHolds(msw)
    answersSummaryLogUploadWindow(msw, {
      status: 'closed',
      to: daysFromToday(-1)
    })

    const { body } = await visit(server)

    expect(bannersOn(body)).toStrictEqual([])
  })

  it('reads each window once for the page', async ({ server, msw }) => {
    backendHolds(msw)
    const uploads = answersSummaryLogUploadWindow(msw)
    const prns = answersPrnIssuingWindow(msw)

    await visit(server)

    expect(pathsOf(uploads)).toStrictEqual([
      `${registrationPath}/accreditations/${year}/summary-log-upload-window`
    ])
    expect(pathsOf(prns)).toStrictEqual([prnIssuingWindowPath])
  })
})

describe('the PRNs card and waste balance once the issuing window has closed', () => {
  const closedMessage = `The ${year} PRN issuing window has closed. You can no longer create and manage PRNs for ${year}.`

  beforeEach(pointAtWs2)

  afterEach(restoreTheWs2BaseUrl)

  it('offers creating and managing PRNs while the window is open', async ({
    server,
    msw
  }) => {
    backendHolds(msw)

    const { body } = await visit(server)

    expect(body.textContent).toContain('Create and manage PRNs.')
    expect(body.textContent).not.toContain(closedMessage)
    expect(hrefOf(body, 'Create new PRN')).toBe(
      `${accreditationPath}/packaging-recycling-notes/create`
    )
  })

  it.for([
    { session: 'a session that can write', auth: operator },
    {
      session: 'a session that cannot write',
      auth: buildMockAuth({
        linkedOrganisationId: organisationId,
        scope: [SCOPES.organisationRead]
      })
    }
  ])(
    'tells $session the window has closed and links to the year’s PRNs',
    async ({ auth }, { server, msw }) => {
      backendHolds(msw, { issuingWindow: ACTIVITY_WINDOW_STATUS.CLOSED })

      const { statusCode, body } = await visit(server, { auth })

      expect(statusCode).toBe(statusCodes.ok)
      expect(body.textContent).toContain(closedMessage)
      expect(hrefOf(body, `View your ${year} PRNs`)).toBe(
        `${accreditationPath}/packaging-recycling-notes`
      )
      expect(queryByRole(body, 'link', { name: 'Create new PRN' })).toBeNull()
      expect(queryByRole(body, 'link', { name: 'Manage PRNs' })).toBeNull()
    }
  )

  it('shows the whole balance as unused, split into its December portions', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      issuingWindow: ACTIVITY_WINDOW_STATUS.CLOSED,
      balances: () =>
        HttpResponse.json({
          [accreditationNumber]: {
            amount: 1500,
            availableAmount: 1234.5,
            decemberAvailableAmount: 200,
            nonDecemberAvailableAmount: 1034.5
          }
        })
    })

    const { body } = await visit(server)

    expect(body.textContent).toContain(`${year} unused waste balance`)
    expect(
      [
        'december-waste-balance',
        'non-december-waste-balance',
        'total-waste-balance'
      ].map((testId) => queryByTestId(body, testId)?.textContent)
    ).toStrictEqual([
      '200.00 tonnes (no longer available)',
      '1,034.50 tonnes (no longer available)',
      '1,234.50 tonnes (no longer available)'
    ])
    expect(body.textContent).toContain(
      'You can no longer use your waste balance to create PRNs.'
    )
  })

  it('shows only the unused total for an accreditation with no December pool', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      issuingWindow: ACTIVITY_WINDOW_STATUS.CLOSED,
      eligibility: { mode: 'manual' }
    })

    const { body } = await visit(server)

    expect(queryByTestId(body, 'december-waste-balance')).toBeNull()
    expect(queryByTestId(body, 'total-waste-balance')?.textContent).toBe(
      '1,234.50 tonnes (no longer available)'
    )
  })
})

describe('the December part-tonne transfer on the waste balance panel', () => {
  const withPartTonne = () =>
    HttpResponse.json({
      [accreditationNumber]: {
        amount: 500.35,
        availableAmount: 500.35,
        decemberAvailableAmount: 120.25,
        decemberPartTonne: 0.25,
        nonDecemberAvailableAmount: 380.1
      }
    })

  beforeEach(() => {
    pointAtWs2()
    config.set('featureFlags.decemberPartTonneTransfer', true)
  })

  afterEach(() => {
    restoreTheWs2BaseUrl()
    config.set('featureFlags.decemberPartTonneTransfer', false)
  })

  it('links to the transfer of the December part-tonne', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      balances: withPartTonne,
      declarationWindow: ACTIVITY_WINDOW_STATUS.OPEN
    })

    const { body } = await visit(server)

    expect(
      hrefOf(
        body,
        'transfer the part-tonne increment from your December waste balance'
      )
    ).toBe(`${accreditationPath}/december-part-tonne-transfer`)
    expect(
      queryByTestId(body, 'december-balance-panel')?.textContent
    ).toContain('create PRNs from either of your waste balances')
  })

  it('offers a session that cannot write no transfer', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      balances: withPartTonne,
      declarationWindow: ACTIVITY_WINDOW_STATUS.OPEN
    })

    const { body } = await visit(server, {
      auth: buildMockAuth({
        linkedOrganisationId: organisationId,
        scope: [SCOPES.organisationRead]
      })
    })

    expect(queryByTestId(body, 'december-part-tonne-transfer-link')).toBeNull()
  })

  it('offers a suspended accreditation no transfer', async ({
    server,
    msw
  }) => {
    backendHolds(msw, {
      registration: {
        ...reprocessor,
        accreditations: {
          [year]: accreditationWith('suspended', ['approved', 'suspended'])
        }
      },
      balances: withPartTonne,
      declarationWindow: ACTIVITY_WINDOW_STATUS.OPEN
    })

    const { body } = await visit(server)

    expect(queryByTestId(body, 'december-part-tonne-transfer-link')).toBeNull()
  })

  it('offers no transfer while the feature is off', async ({ server, msw }) => {
    config.set('featureFlags.decemberPartTonneTransfer', false)
    backendHolds(msw, {
      balances: withPartTonne,
      declarationWindow: ACTIVITY_WINDOW_STATUS.OPEN
    })

    const { body } = await visit(server)

    expect(queryByTestId(body, 'december-part-tonne-transfer-link')).toBeNull()
  })
})
