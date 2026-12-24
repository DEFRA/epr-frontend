import { http, HttpResponse } from 'msw'

import { config } from '#config/config.js'
import { ACCREDITATION_STATUS } from '#domain/organisations/model.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { buildMockAuth } from '#server/common/test-helpers/auth-helper.js'
import { getCsrfToken } from '#server/common/test-helpers/csrf-helper.js'
import { answersDecemberWasteDeclarationWindow } from '#server/common/test-helpers/december-waste-declaration-window.js'
import {
  buildAccreditationView,
  buildOrganisationView,
  buildRegistrationView
} from '#server/common/test-helpers/organisation-view-fixtures.js'
import { answersPrnIssuingWindow } from '#server/common/test-helpers/prn-issuing-window.js'

/**
 * @import { SetupServer } from 'msw/node'
 * @import { HapiServer } from '#server/common/hapi-types.js'
 * @import { ActivityWindowStatus } from '#server/common/enums/activity-window-status.js'
 * @import { AccreditationStatus } from '#domain/organisations/model.js'
 */

const organisationNumber = '500001'

export const homepage =
  '/organisations/500001/registrations/R26ENG0001/accreditations/2026'

export const confirmUrl = `${homepage}/december-part-tonne-transfer`

const backendAccreditationUrl = `${config.get('eprBackendUrl')}${homepage}`

export const operator = buildMockAuth()

export const balanceWithPartTonne = Object.freeze({
  amount: 500.35,
  availableAmount: 500.35,
  decemberAmount: 120.25,
  decemberAvailableAmount: 120.25,
  decemberPartTonne: 0.25,
  nonDecemberAvailableAmount: 380.1
})

export const balanceAfterTransfer = Object.freeze({
  amount: 500.35,
  availableAmount: 500.35,
  decemberAmount: 120,
  decemberAvailableAmount: 120,
  decemberPartTonne: 0,
  nonDecemberAvailableAmount: 380.35
})

/**
 * The organisation holding the accreditation, with the accreditation in
 * `status`.
 * @param {AccreditationStatus} status
 */
const organisationWith = (status) =>
  buildOrganisationView({
    registrations: {
      R26ENG0001: buildRegistrationView({
        accreditations: {
          2026: buildAccreditationView({
            status: { current: status, timeline: [] }
          })
        }
      })
    }
  })

/**
 * Answers the reads behind the confirmation page as the backend does.
 * @param {SetupServer} msw
 * @param {{
 *   wasteBalance?: object,
 *   mode?: 'pool' | 'manual' | 'none',
 *   declarationWindow?: ActivityWindowStatus,
 *   issuingWindow?: ActivityWindowStatus,
 *   accreditationStatus?: AccreditationStatus
 * }} [answers]
 */
export const backendHolds = (
  msw,
  {
    wasteBalance = balanceWithPartTonne,
    mode = 'pool',
    declarationWindow = ACTIVITY_WINDOW_STATUS.OPEN,
    issuingWindow = ACTIVITY_WINDOW_STATUS.OPEN,
    accreditationStatus = ACCREDITATION_STATUS.APPROVED
  } = {}
) => {
  answersDecemberWasteDeclarationWindow(msw, { status: declarationWindow })
  answersPrnIssuingWindow(msw, { status: issuingWindow })
  msw.use(
    http.get(
      `${config.get('eprBackendUrl')}/organisations/${organisationNumber}`,
      () => HttpResponse.json(organisationWith(accreditationStatus))
    ),
    http.get(`${backendAccreditationUrl}/waste-balance`, () =>
      HttpResponse.json(wasteBalance, { headers: { etag: '"6"' } })
    ),
    http.get(
      `${backendAccreditationUrl}/packaging-recycling-notes/december-prn-eligibility`,
      () => HttpResponse.json({ mode })
    )
  )
}

/**
 * Answers the transfer with `status`, refusing it with `code` where given, and
 * records each request made for it.
 * @param {SetupServer} msw
 * @param {{ status: number, code?: string }} answer
 */
export const backendAnswersTransfer = (msw, { status, code }) => {
  /** @type {{ ifMatch: string | null, body: unknown }[]} */
  const requests = []

  msw.use(
    http.post(
      `${backendAccreditationUrl}/waste-balance-transfers`,
      async ({ request }) => {
        requests.push({
          ifMatch: request.headers.get('if-match'),
          body: await request.json()
        })
        return code
          ? HttpResponse.json(
              { errors: [{ status: String(status), code, title: 'Refused' }] },
              {
                status,
                headers: { 'content-type': 'application/vnd.api+json' }
              }
            )
          : HttpResponse.json({}, { status })
      }
    )
  )

  return requests
}

/**
 * The cookies a response sets, as a request header carrying them on.
 * @param {string | string[] | undefined} setCookie
 * @param {string} [carried] - cookies already held
 */
export const cookiesAfter = (setCookie, carried = '') => {
  const set = (Array.isArray(setCookie) ? setCookie : [setCookie ?? ''])
    .filter(Boolean)
    .map((cookie) => cookie.split(';')[0])
  const byName = new Map(
    [...carried.split('; ').filter(Boolean), ...set].map((cookie) => [
      cookie.split('=')[0],
      cookie
    ])
  )
  return [...byName.values()].join('; ')
}

/**
 * Posts the confirmation form as the page writes it, and answers the
 * response with the cookies to carry to the page it redirects to.
 * @param {HapiServer} server
 * @param {Record<string, string>} form
 */
export const submitConfirmation = async (server, form) => {
  const { cookie, crumb } = await getCsrfToken(server, confirmUrl, {
    auth: operator
  })
  const response = await server.inject({
    method: 'POST',
    url: confirmUrl,
    auth: operator,
    headers: { cookie },
    payload: { tonnage: '0.25', version: '"6"', ...form, crumb }
  })

  return {
    response,
    cookie: cookiesAfter(response.headers['set-cookie'], cookie)
  }
}
