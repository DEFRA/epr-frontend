import { ACCOUNT_LINKING_PATH } from '#server/account/linking/controller.js'
import { fetchUserOrganisations } from '#server/auth/helpers/fetch-user-organisations.js'
import { readsAsARegulator } from '#server/auth/reads-as-a-regulator.js'
import { organisationNumberOf } from '#server/common/helpers/organisations/organisation-number-of.js'
import { paths } from '#server/paths.js'
import { organisationPath } from '#server/reports/helpers/report-paths.js'

const SUMMARY_LOG_GUIDANCE_URL =
  'https://www.gov.uk/government/publications/summary-log-templates-for-uk-packaging-waste/recording-uk-packaging-waste-in-summary-logs-supplementary-guidance'
const APPLY_FOR_REGISTRATION_URL =
  'https://www.gov.uk/guidance/packaging-waste-apply-for-registration-and-accreditation-as-a-reprocessor-or-exporter'
const SUMMARY_LOGS_OVERVIEW_URL =
  'https://www.gov.uk/guidance/summary-logs-for-uk-packaging-waste-an-overview'

/**
 * Determines the appropriate href for the "Start now" button based on auth state
 * @param {HapiRequest} request - Hapi request object
 * @returns {Promise<string>} The href for the start button
 */
async function getStartNowHref(request) {
  if (!request.auth.isAuthenticated) {
    return request.localiseUrl(paths.auth.defraId.login)
  }

  const { backendToken } = request.auth.credentials
  const organisations = await fetchUserOrganisations(backendToken)

  if (organisations.linked) {
    return request.localiseUrl(
      organisationPath({
        organisationNumber: organisationNumberOf(organisations.linked)
      })
    )
  }

  return request.localiseUrl(ACCOUNT_LINKING_PATH)
}

/**
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
export const controller = {
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler: async (request, h) => {
    // A regulator holds no organisation, so the backend refuses them this page's read.
    if (readsAsARegulator(request.auth.credentials)) {
      return h.redirect(request.localiseUrl(paths.regulators.home))
    }

    const { t: localise } = request
    const startNowHref = await getStartNowHref(request)

    return h.view('home/index', {
      pageTitle: localise('home:pageTitle'),
      startNowHref,
      summaryLogGuidanceUrl: SUMMARY_LOG_GUIDANCE_URL,
      applyForRegistrationUrl: APPLY_FOR_REGISTRATION_URL,
      summaryLogsOverviewUrl: SUMMARY_LOGS_OVERVIEW_URL
    })
  }
}

/**
 * Redirect handler for / to /start
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
export const redirectToStart = {
  /**
   * @param {HapiRequest} request
   * @param {ResponseToolkit} h
   */
  handler(request, h) {
    return h.redirect(request.localiseUrl(paths.start))
  }
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 */
