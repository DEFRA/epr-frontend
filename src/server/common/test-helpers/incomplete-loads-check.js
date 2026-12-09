import { http, HttpResponse } from 'msw'

import { config } from '#config/config.js'

/**
 * @import { SetupServer } from 'msw/node'
 */

const backendRegistrationPath = `${config.get('eprBackendUrl')}/organisations/:organisationNumber/registrations/:registrationNumber`

/**
 * Answers the incomplete loads check for either kind of stream, and records the
 * URL and `Accept` header of each request made for it.
 * @param {SetupServer} msw
 * @param {{ hasIncompleteLoads?: boolean, answer?: () => Response }} [options]
 */
export const answersIncompleteLoadsCheck = (
  msw,
  { hasIncompleteLoads = false, answer } = {}
) => {
  /** @type {{ url: string, accept: string | null }[]} */
  const requests = []

  /** @type {Parameters<typeof http.get>[1]} */
  const resolver = ({ request }) => {
    requests.push({ url: request.url, accept: request.headers.get('accept') })

    if (answer) {
      return answer()
    }

    const self = new URL(request.url).pathname

    return HttpResponse.json(
      {
        data: {
          type: 'incompleteLoads',
          id: 'stream-id',
          links: {
            self,
            ...(hasIncompleteLoads && { records: `${self}/records.csv` })
          },
          attributes: { hasIncompleteLoads }
        }
      },
      { headers: { 'content-type': 'application/vnd.api+json' } }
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
