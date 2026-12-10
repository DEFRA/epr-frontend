import { http, HttpResponse } from 'msw'

import { config } from '#config/config.js'
import { JSON_API_MEDIA_TYPE } from '#server/common/helpers/backend-client.js'

/**
 * @import { SetupServer } from 'msw/node'
 */

const backendRegistrationPath = `${config.get('eprBackendUrl')}/organisations/:organisationNumber/registrations/:registrationNumber`

/**
 * Answers the incomplete loads check for either kind of stream as the backend
 * does, and records the URL and `Accept` header of each request made for it.
 * @param {SetupServer} msw
 * @param {{ status?: string, answer?: () => Response | Promise<Response> }} [options]
 */
export const answersIncompleteLoadsCheck = (
  msw,
  { status = 'noSubmittedSummaryLog', answer } = {}
) => {
  /** @type {{ url: string, accept: string | null }[]} */
  const requests = []

  /** @type {Parameters<typeof http.get>[1]} */
  const resolver = ({ request, params }) => {
    requests.push({ url: request.url, accept: request.headers.get('accept') })

    if (answer) {
      return answer()
    }

    const self = new URL(request.url).pathname

    return HttpResponse.json(
      {
        data: {
          type: 'incompleteLoads',
          id: `${params.organisationNumber}/${params.registrationNumber}/${params.year}`,
          links: {
            self,
            ...(status === 'available' && { records: `${self}/records.csv` })
          },
          attributes: { status }
        },
        links: { self }
      },
      { headers: { 'content-type': JSON_API_MEDIA_TYPE } }
    )
  }

  msw.use(
    http.get(
      `${backendRegistrationPath}/accreditations/:year/incomplete-loads`,
      resolver
    ),
    http.get(`${backendRegistrationPath}/incomplete-loads/:year`, resolver)
  )

  return requests
}
