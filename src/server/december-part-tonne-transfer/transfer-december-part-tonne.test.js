import { http, HttpResponse } from 'msw'
import { describe, expect } from 'vitest'

import { config } from '#config/config.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import { it } from '#vite/fixtures/server.js'

import {
  TRANSFER_OUTCOME,
  transferDecemberPartTonne
} from './transfer-december-part-tonne.js'

/**
 * @import { SetupServer } from 'msw/node'
 */

const transfersUrl = `${config.get('eprBackendUrl')}/organisations/500001/registrations/R26ENG0001/accreditations/2026/waste-balance-transfers`

const params = {
  keys: {
    organisationNumber: toOrganisationNumber('500001'),
    registrationNumber: toRegistrationNumber('R26ENG0001'),
    year: toYear(2026)
  },
  tonnage: 0.25,
  version: '"6"',
  backendToken: toBackendToken('a-token')
}

/**
 * @param {SetupServer} msw
 * @param {number} status
 * @param {string} code
 */
const refusesWith = (msw, status, code) =>
  msw.use(
    http.post(transfersUrl, () =>
      HttpResponse.json(
        { errors: [{ status: String(status), code, title: 'Refused' }] },
        { status, headers: { 'content-type': 'application/vnd.api+json' } }
      )
    )
  )

describe(transferDecemberPartTonne, () => {
  it('posts a JSON:API transfer with the version in If-Match', async ({
    msw
  }) => {
    /** @type {{ headers: Record<string, string | null>, body: unknown }[]} */
    const requests = []
    msw.use(
      http.post(transfersUrl, async ({ request }) => {
        requests.push({
          headers: {
            accept: request.headers.get('accept'),
            contentType: request.headers.get('content-type'),
            ifMatch: request.headers.get('if-match')
          },
          body: await request.json()
        })
        return HttpResponse.json({}, { status: 201 })
      })
    )

    await expect(transferDecemberPartTonne(params)).resolves.toBe(
      TRANSFER_OUTCOME.TRANSFERRED
    )
    expect(requests).toStrictEqual([
      {
        headers: {
          accept: 'application/vnd.api+json',
          contentType: 'application/vnd.api+json',
          ifMatch: '"6"'
        },
        body: {
          data: {
            type: 'wasteBalanceTransfers',
            attributes: { kind: 'decemberPartTonne', tonnage: 0.25 }
          }
        }
      }
    ])
  })

  it.for([
    { status: 412, code: 'precondition-failed', outcome: 'balance-moved-on' },
    { status: 409, code: 'waste-balance-changed', outcome: 'balance-moved-on' },
    { status: 409, code: 'nothing-to-transfer', outcome: 'balance-moved-on' },
    { status: 403, code: 'accreditation-not-approved', outcome: 'not-allowed' },
    {
      status: 409,
      code: 'waste-balance-transfers-closed',
      outcome: 'not-allowed'
    }
  ])(
    'answers $outcome when the backend refuses with $code',
    async ({ status, code, outcome }, { msw }) => {
      refusesWith(msw, status, code)

      await expect(transferDecemberPartTonne(params)).resolves.toBe(outcome)
    }
  )

  it('rethrows a part-tonne mismatch', async ({ msw }) => {
    refusesWith(msw, 422, 'part-tonne-mismatch')

    await expect(transferDecemberPartTonne(params)).rejects.toMatchObject({
      output: { statusCode: 422 }
    })
  })

  it('rethrows a failure with no code', async ({ msw }) => {
    msw.use(
      http.post(transfersUrl, () => new HttpResponse(null, { status: 500 }))
    )

    await expect(transferDecemberPartTonne(params)).rejects.toMatchObject({
      output: { statusCode: 500 }
    })
  })
})
