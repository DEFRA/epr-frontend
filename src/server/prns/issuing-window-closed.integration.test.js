import { prnStatuses } from '#server/common/constants/statuses.js'
import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toAccreditationNumber } from '#server/common/helpers/accreditation-number.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import {
  extractCookieValues,
  mergeCookies
} from '#server/common/test-helpers/cookie-helper.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { answersDecemberWasteDeclarationWindow } from '#server/common/test-helpers/december-waste-declaration-window.js'
import {
  buildAccreditationView,
  buildOrganisationView,
  buildRegistrationView
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import {
  answersPrnIssuingWindow,
  issuingWindowClosedBody
} from '#server/common/test-helpers/prn-issuing-window.js'
import { buildPrnResource } from '#server/common/test-helpers/prn-fixtures.js'
import organisationsFixture from '#fixtures/waste-organisations/organisations.json' with { type: 'json' }
import { it } from '#vite/fixtures/server.js'
import { ACCREDITATION_STATUS } from '#domain/organisations/model.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { PrnStatus } from '#server/common/constants/statuses.js'
 * @import { AccreditationStatus } from '#domain/organisations/model.js'
 */

const backendUrl = config.get('eprBackendUrl')

const registrationNumber = 'R26EN0000000001PL'
const prnId = 'prn-789'
const listPath = `/organisations/500123/registrations/${registrationNumber}/accreditations/2026/packaging-recycling-notes`
const notePath = `${listPath}/${prnId}`
const crumbSource = '/organisations/500123'
const recipientId = organisationsFixture.organisations[0].id

const mockAuth = {
  strategy: 'session',
  credentials: buildMockAuth().credentials
}

/**
 * @param {'reprocessor' | 'exporter'} wasteProcessingType
 * @param {AccreditationStatus} accreditationStatus
 */
const organisationOf = (wasteProcessingType, accreditationStatus) =>
  buildOrganisationView({
    organisationNumber: toOrganisationNumber('500123'),
    registrations: {
      [registrationNumber]: buildRegistrationView({
        wasteProcessingType,
        accreditations: {
          2026: buildAccreditationView({
            accreditationNumber: toAccreditationNumber('ACC001234'),
            status: {
              current: accreditationStatus,
              timeline: [
                { status: accreditationStatus, at: '2026-01-01T00:00:00.000Z' }
              ]
            }
          })
        }
      })
    }
  })

/**
 * @param {SetupServer} msw
 * @param {{
 *   issuingWindow?: 'open' | 'closed' | 'none',
 *   noteStatus?: PrnStatus,
 *   wasteProcessingType?: 'reprocessor' | 'exporter',
 *   accreditationStatus?: AccreditationStatus
 * }} [backend]
 */
const givenBackend = (
  msw,
  {
    issuingWindow = 'closed',
    noteStatus = 'awaiting_authorisation',
    wasteProcessingType = 'reprocessor',
    accreditationStatus = ACCREDITATION_STATUS.APPROVED
  } = {}
) => {
  const window =
    issuingWindow === 'none' ? { found: false } : { status: issuingWindow }
  answersPrnIssuingWindow(msw, window)
  answersDecemberWasteDeclarationWindow(msw, window)
  msw.use(
    http.get(`${backendUrl}/organisations/500123`, () =>
      HttpResponse.json(
        organisationOf(wasteProcessingType, accreditationStatus)
      )
    ),
    http.get(`${backendUrl}/organisations/500123/years`, () =>
      HttpResponse.json({ years: [2026] })
    ),
    http.get(/\/december-prn-eligibility$/, () =>
      HttpResponse.json({ mode: 'none' })
    ),
    http.get(`${backendUrl}/organisations/500123/waste-balances/2026`, () =>
      HttpResponse.json({ ACC001234: { amount: 1000, availableAmount: 1000 } })
    ),
    http.get(`${backendUrl}${notePath}`, () =>
      HttpResponse.json(
        buildPrnResource({
          status: {
            current: noteStatus,
            timeline: [
              {
                status: noteStatus,
                at: '2026-01-15T10:00:00.000Z',
                by: { name: 'Creator User' }
              }
            ]
          }
        })
      )
    ),
    http.post(/\/packaging-recycling-notes$/, () =>
      HttpResponse.json(issuingWindowClosedBody, {
        status: statusCodes.conflict
      })
    ),
    http.post(/\/status$/, () =>
      HttpResponse.json(issuingWindowClosedBody, {
        status: statusCodes.conflict
      })
    )
  )
}

/**
 * Which parts of the issuing window closed page a response carries.
 * @param {string} payload
 */
const closedPageOf = (payload) => ({
  heading: payload.includes('The 2026 PRN issuing window has closed'),
  body: payload.includes('You can no longer create and manage PRNs for 2026.'),
  link: payload.includes(`href="${listPath}"`),
  listLinkText: payload.includes('View your 2026 PRNs')
})

const WHOLE_CLOSED_PAGE = {
  heading: true,
  body: true,
  link: true,
  listLinkText: true
}

describe('a PRN write page once the issuing window has closed', () => {
  it.for([
    { page: 'create', url: `${listPath}/create` },
    { page: 'delete', url: `${notePath}/delete` },
    { page: 'cancel', url: `${notePath}/cancel` },
    { page: 'discard', url: `${notePath}/discard` }
  ])(
    'shows the issuing window closed page on $page once the window has closed',
    async ({ url }, { server, msw }) => {
      givenBackend(msw)

      const { statusCode, payload } = await server.inject({
        method: 'GET',
        url,
        auth: mockAuth
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(closedPageOf(payload)).toStrictEqual(WHOLE_CLOSED_PAGE)
    }
  )

  it('names PERNs for an exporter', async ({ server, msw }) => {
    givenBackend(msw, { wasteProcessingType: 'exporter' })

    const { payload } = await server.inject({
      method: 'GET',
      url: `${listPath}/create`,
      auth: mockAuth
    })

    expect(payload).toContain('The 2026 PERN issuing window has closed')
    expect(payload).toContain('View your 2026 PERNs')
  })

  it('shows the create page while the window is open', async ({
    server,
    msw
  }) => {
    givenBackend(msw, { issuingWindow: 'open' })

    const { statusCode, payload } = await server.inject({
      method: 'GET',
      url: `${listPath}/create`,
      auth: mockAuth
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(payload).not.toContain('issuing window has closed')
  })
  it('is not found for a cancelled accreditation, which has no issuing window', async ({
    server,
    msw
  }) => {
    givenBackend(msw, {
      issuingWindow: 'none',
      accreditationStatus: ACCREDITATION_STATUS.CANCELLED
    })

    const { statusCode, payload } = await server.inject({
      method: 'GET',
      url: `${listPath}/create`,
      auth: mockAuth
    })

    expect(statusCode).toBe(statusCodes.notFound)
    expect(payload).not.toContain('issuing window has closed')
  })
})

describe('a PRN write the backend refuses because the issuing window has closed', () => {
  it.for(
    /** @type {Array<{ write: string, url: string, payload: object, noteStatus: PrnStatus }>} */ ([
      {
        write: 'create',
        url: `${listPath}/create`,
        payload: {
          tonnage: '10',
          recipient: recipientId,
          wasteProcessingType: 'reprocessor'
        },
        noteStatus: prnStatuses.draft
      },
      {
        write: 'issue',
        url: `${notePath}/issue`,
        payload: {},
        noteStatus: prnStatuses.awaitingAuthorisation
      },
      {
        write: 'delete',
        url: `${notePath}/delete`,
        payload: {},
        noteStatus: prnStatuses.awaitingAuthorisation
      },
      {
        write: 'cancel',
        url: `${notePath}/cancel`,
        payload: {},
        noteStatus: prnStatuses.awaitingCancellation
      }
    ])
  )(
    'shows the issuing window closed page when the backend refuses $write as closed',
    async ({ url, payload, noteStatus }, { server, msw }) => {
      givenBackend(msw, { issuingWindow: 'open', noteStatus })
      const { cookie, crumb } = await getCsrfToken(server, crumbSource, {
        auth: mockAuth
      })

      const response = await server.inject({
        method: 'POST',
        url,
        auth: mockAuth,
        headers: { cookie },
        payload: { ...payload, crumb }
      })

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(closedPageOf(response.payload)).toStrictEqual(WHOLE_CLOSED_PAGE)
    }
  )

  it.for([
    { write: 'confirm', path: 'view' },
    { write: 'discard', path: 'discard' }
  ])(
    'shows the issuing window closed page when the backend refuses $write of a draft as closed',
    async ({ path }, { server, msw }) => {
      givenBackend(msw, { issuingWindow: 'open', noteStatus: 'draft' })
      msw.use(
        http.post(/\/packaging-recycling-notes$/, () =>
          HttpResponse.json(buildPrnResource(), {
            status: statusCodes.created
          })
        )
      )
      const { cookie: crumbCookie, crumb } = await getCsrfToken(
        server,
        crumbSource,
        { auth: mockAuth }
      )
      const created = await server.inject({
        method: 'POST',
        url: `${listPath}/create`,
        auth: mockAuth,
        headers: { cookie: crumbCookie },
        payload: {
          tonnage: '100',
          recipient: recipientId,
          wasteProcessingType: 'reprocessor',
          crumb
        }
      })
      const cookie = mergeCookies(
        crumbCookie,
        ...extractCookieValues(created.headers['set-cookie'])
      )

      const response = await server.inject({
        method: 'POST',
        url: `${notePath}/${path}`,
        auth: mockAuth,
        headers: { cookie },
        payload: { crumb }
      })

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(closedPageOf(response.payload)).toStrictEqual(WHOLE_CLOSED_PAGE)
    }
  )
})
