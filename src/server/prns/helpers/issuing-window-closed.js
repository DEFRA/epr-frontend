import Boom from '@hapi/boom'

import { isBackendRefusalWithCode } from '#server/common/helpers/activity-window.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { isIssuingWindowClosed } from '../issuing-window.js'
import { toAccreditationKeys } from './fetch-prn-context.js'
import { prnsPath } from './prn-resource.js'

export const RELEVANT_YEAR_CLOSED = 'relevant-year-closed'

const VIEW_NAME = 'prns/issuing-window-closed'

/**
 * The page a PRN write address answers once its year's issuing window has
 * closed.
 * @param {HapiRequest & { params: PrnListParams }} request
 * @param {ResponseToolkit} h
 * @returns {Promise<ResponseObject>}
 */
export const issuingWindowClosedPage = async (request, h) => {
  const keys = toAccreditationKeys(request.params)
  const { registration } = await fetchRequiredAccreditation(
    keys,
    request.auth.credentials.backendToken
  )
  const { noteType, noteTypePlural } = getNoteTypeDisplayNames(registration)
  const localise = request.t
  const heading = localise('prns:issuingWindowClosed:heading', {
    year: keys.year,
    noteType
  })

  return h.view(VIEW_NAME, {
    pageTitle: heading,
    heading,
    body: localise('prns:issuingWindowClosed:body', {
      year: keys.year,
      noteTypePlural
    }),
    listPath: request.localiseUrl(prnsPath(keys)),
    listLinkText: localise('prns:issuingWindowClosed:listLink', {
      year: keys.year,
      noteTypePlural
    })
  })
}

/**
 * Answers a PRN write the backend refused because the year's issuing window
 * has closed with the issuing window closed page; any other response goes on.
 * @param {HapiRequest & { params: PrnListParams }} request
 * @param {ResponseToolkit} h
 */
export const answerIssuingWindowClosed = async (request, h) =>
  Boom.isBoom(request.response) &&
  isBackendRefusalWithCode(request.response, RELEVANT_YEAR_CLOSED)
    ? issuingWindowClosedPage(request, h)
    : h.continue

/**
 * The route, answering the issuing window closed page once the year's window
 * has closed.
 * @template {Partial<HapiServerRoute<HapiRequest>>} R
 * @param {R} route
 * @returns {R}
 */
export const untilIssuingWindowCloses = (route) => ({
  ...route,
  options: {
    ...route.options,
    pre: [
      ...(route.options?.pre ?? []),
      {
        /**
         * @param {HapiRequest & { params: PrnListParams }} request
         * @param {ResponseToolkit} h
         */
        method: async (request, h) =>
          (await isIssuingWindowClosed(
            toAccreditationKeys(request.params),
            request.auth.credentials.backendToken
          ))
            ? (await issuingWindowClosedPage(request, h)).takeover()
            : h.continue
      }
    ]
  }
})

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnListParams } from './session-types.js'
 */
