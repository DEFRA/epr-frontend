import { isBackendRefusalWithCode } from '#server/common/helpers/activity-window.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { isIssuingWindowOpen } from '../issuing-window.js'
import { toAccreditationKeys } from './fetch-prn-context.js'
import { prnsPath } from './prn-resource.js'

export const RELEVANT_YEAR_CLOSED = 'relevant-year-closed'

const VIEW_NAME = 'prns/issuing-window-closed'

/**
 * @param {{ output?: { payload?: unknown } }} error
 */
export const isIssuingWindowClosedRefusal = (error) =>
  isBackendRefusalWithCode(error, RELEVANT_YEAR_CLOSED)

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
 * The route, answering the issuing window closed page once the year's window
 * has closed.
 * @template {Partial<HapiServerRoute<HapiRequest>>} R
 * @param {R} route
 * @returns {R}
 */
export const onlyWhileIssuingWindowOpen = (route) => ({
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
          (await isIssuingWindowOpen(
            toAccreditationKeys(request.params),
            request.auth.credentials.backendToken
          ))
            ? h.continue
            : (await issuingWindowClosedPage(request, h)).takeover()
      }
    ]
  }
})

/**
 * @import { ResponseObject, ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnListParams } from './session-types.js'
 */
