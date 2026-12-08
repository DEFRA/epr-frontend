import { config } from '#config/config.js'
import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { hasWriteScope } from '#server/auth/scopes.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import { notFound } from '#server/common/helpers/logging/cdp-boom.js'
import { getMaterialDisplayName } from '#server/common/helpers/materials/get-display-material.js'
import { findRecordIds } from '#server/common/helpers/natural-keys/find-record-ids.js'
import { isAccreditationActive } from '#server/common/helpers/organisations/accreditation-helpers.js'
import { fetchRegistration } from '#server/common/helpers/organisations/fetch-registration.js'
import {
  accreditationIn,
  defaultMaterialsHomepagePath,
  materialsHomepage
} from '#server/common/helpers/organisations/registration-in-view.js'
import {
  buildManageLink,
  hasSwitchedOver
} from '#server/common/helpers/manage-link/build-manage-link.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { buildReapplyAccreditation } from '#server/common/helpers/reapply-accreditation/build-reapply-accreditation.js'
import { redirectPreservingMethod } from '#server/common/helpers/redirect-preserving-method.js'
import {
  showsDecemberBalance,
  toDecemberBalanceBreakdown
} from '#server/common/helpers/waste-balance/december-balance.js'
import { fetchAccreditationBalance } from '#server/common/helpers/waste-balance/fetch-accreditation-balance.js'
import { getStatusClass } from '#server/organisations/helpers/status-helpers.js'
import { homePath } from '#server/organisations/home-page.js'
import {
  accreditationPath,
  registeredOnlyPath,
  reportsListPath,
  summaryLogUploadPathUnder
} from '#server/reports/helpers/report-paths.js'
import capitalize from 'lodash-es/capitalize.js'

/**
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { RegistrationNumber } from '#server/common/helpers/registration-number.js'
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { Accreditation, RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { ManageLink } from '#server/common/helpers/manage-link/build-manage-link.js'
 * @import { ReapplyLink } from '#server/common/helpers/reapply-accreditation/build-reapply-accreditation.js'
 * @import { DecemberBalanceBreakdown } from '#server/common/helpers/waste-balance/december-balance.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { AccreditationKeys, RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 */

const VIEW = 'registrations/index'

/** @typedef {{ href: string; text: string }} Link */

/**
 * @typedef {{
 *   reference: string | undefined;
 *   status: string;
 *   class: string;
 * }} TaggedReference
 */

/**
 * @typedef {(
 *   { exists: true } & TaggedReference
 *   | { exists: false }
 * )} MaybeTaggedReference
 */

/**
 * @typedef {{
 *   accreditation: MaybeTaggedReference;
 *   backUrl: string;
 *   contactRegulatorUrl: string;
 *   hasSiteName: boolean;
 *   heading: string;
 *   isExporter: boolean;
 *   manageLink: ManageLink | null;
 *   pageTitle: string;
 *   prns: { description: string; link: Link; manageLink: Link; title: string } | null;
 *   reapplyAccreditation: ReapplyLink | null;
 *   registration: TaggedReference;
 *   reports: { link: Link };
 *   siteName: string | null;
 *   uploadSummaryLogUrl: string;
 *   wasteBalance: {
 *     availableAmount: number | null;
 *     noteTypePlural: 'PRNs' | 'PERNs';
 *     breakdown: DecemberBalanceBreakdown | null;
 *   };
 * }} RegistrationViewModel
 */

/**
 * @typedef {{
 *   organisationNumber: OrganisationNumber,
 *   registrationNumber: RegistrationNumber,
 *   year: Year
 * }} OperatorAccreditationParams
 */

/**
 * @typedef {{
 *   organisationNumber: OrganisationNumber,
 *   registrationNumber: RegistrationNumber
 * }} OperatorRegistrationParams
 */

/**
 * @typedef {OperatorRegistrationParams & { year: Year }} OperatorRegisteredOnlyParams
 */

/**
 * @param {{ reference: string | undefined; status: string }} params
 * @returns {TaggedReference}
 */
const buildTaggedReference = ({ reference, status }) => ({
  reference,
  status: capitalize(status),
  class: getStatusClass(status)
})

/**
 * The accreditation's tag, or none once it is no longer live.
 * @param {Accreditation} accreditation
 * @returns {MaybeTaggedReference}
 */
const toAccreditationTag = (accreditation) =>
  isAccreditationActive(accreditation)
    ? {
        ...buildTaggedReference({
          reference: accreditation.accreditationNumber,
          status: accreditation.status.current
        }),
        exists: true
      }
    : { exists: false }

/**
 * A string, or its read-only variant for a session holding no write scope.
 * @param {HapiRequest} request
 * @param {string} key
 * @returns {string}
 */
const keyForSession = (request, key) =>
  hasWriteScope(request.auth.credentials) ? key : `${key}ReadOnly`

/**
 * The site's first address line, for a reprocessor.
 * @param {RegistrationView} registration
 * @param {HapiRequest['t']} localise
 * @returns {string | null}
 */
const toSiteName = (registration, localise) => {
  if (registration.wasteProcessingType === 'exporter') {
    return null
  }

  const { address } = registration.site

  return 'line1' in address
    ? address.line1
    : localise('registrations:unknownSite')
}

/**
 * @param {HapiRequest} request
 * @param {{ noteType: 'PRN' | 'PERN', noteTypePlural: 'PRNs' | 'PERNs' }} noteTypes
 * @param {string} notesPath
 * @returns {NonNullable<RegistrationViewModel['prns']>}
 */
const toPrns = (request, { noteType, noteTypePlural }, notesPath) => {
  const { t: localise } = request

  return {
    description: localise(
      keyForSession(request, 'registrations:notes.description'),
      { noteTypePlural }
    ),
    link: {
      href: request.localiseUrl(`${notesPath}/create`),
      text: localise('registrations:notes.createNew', { noteType })
    },
    manageLink: {
      href: request.localiseUrl(notesPath),
      text: localise(keyForSession(request, 'registrations:notes.manage'), {
        noteTypePlural
      })
    },
    title: localise('registrations:notes.title', { noteTypePlural })
  }
}

/**
 * The manage link for this registration, once the switch-over has passed.
 * @param {{ keys: RegistrationKeys, registration: RegistrationView, switchedOver: boolean }} params
 * @returns {ManageLink | null}
 */
const toManageLink = ({ keys, registration, switchedOver }) =>
  switchedOver
    ? buildManageLink({
        baseUrl: config.get('reapplyAccreditation.baseUrl'),
        organisationNumber: keys.organisationNumber,
        registrationNumber: keys.registrationNumber,
        material: registration.material,
        registrationStatus: registration.status.current
      })
    : null

const manageLinkHasSwitchedOver = () =>
  hasSwitchedOver(new Date(), config.get('manageLink.showFrom'))

/**
 * The page's registration content, the same with or without an accreditation.
 * @param {{
 *   request: HapiRequest,
 *   keys: RegistrationKeys,
 *   registration: RegistrationView,
 *   year: Year,
 *   homepagePath: string
 * }} params
 * @returns {Omit<RegistrationViewModel, 'accreditation' | 'manageLink' | 'prns' | 'reapplyAccreditation'>}
 */
const buildRegistrationViewModel = ({
  request,
  keys,
  registration,
  year,
  homepagePath
}) => {
  const { t: localise, localiseUrl } = request
  const { isExporter, noteTypePlural } = getNoteTypeDisplayNames(registration)
  const siteName = toSiteName(registration, localise)
  const material = getMaterialDisplayName(registration.material)

  return {
    backUrl: localiseUrl(
      homePath(keys.organisationNumber, {
        year,
        exporting: isExporter
      })
    ),
    contactRegulatorUrl: localiseUrl('/contact'),
    hasSiteName: !!siteName,
    heading: localise('registrations:heading', { material, year }),
    isExporter,
    pageTitle: localise('registrations:pageTitle', {
      siteName,
      material,
      year
    }),
    registration: buildTaggedReference({
      reference: keys.registrationNumber,
      status: registration.status.current
    }),
    reports: {
      link: {
        href: localiseUrl(reportsListPath({ ...keys, year })),
        text: localise(keyForSession(request, 'registrations:manageReports'))
      }
    },
    siteName,
    uploadSummaryLogUrl: localiseUrl(summaryLogUploadPathUnder(homepagePath)),
    wasteBalance: { availableAmount: null, noteTypePlural, breakdown: null }
  }
}

/**
 * The operator's registration page for one year's accreditation.
 * @param {{
 *   request: HapiRequest,
 *   keys: AccreditationKeys,
 *   registration: RegistrationView,
 *   year: Year,
 *   accreditation: Accreditation,
 *   wasteBalance: WasteBalance | null,
 *   showsDecember: boolean,
 *   manageLink: ManageLink | null,
 *   reapplyAccreditation: ReapplyLink | null
 * }} params
 * @returns {RegistrationViewModel}
 */
const buildViewModel = ({
  request,
  keys,
  registration,
  year,
  accreditation,
  wasteBalance,
  showsDecember,
  manageLink,
  reapplyAccreditation
}) => {
  const { noteType, noteTypePlural } = getNoteTypeDisplayNames(registration)
  const path = accreditationPath(keys)

  return {
    ...buildRegistrationViewModel({
      request,
      keys,
      registration,
      year,
      homepagePath: isAccreditationActive(accreditation)
        ? path
        : registeredOnlyPath({ ...keys, year })
    }),
    accreditation: toAccreditationTag(accreditation),
    manageLink,
    prns: toPrns(
      request,
      { noteType, noteTypePlural },
      `${path}/packaging-recycling-notes`
    ),
    reapplyAccreditation,
    wasteBalance: {
      availableAmount: wasteBalance?.availableAmount ?? null,
      noteTypePlural,
      breakdown: toDecemberBalanceBreakdown({ showsDecember, wasteBalance })
    }
  }
}

/**
 * The operator's registration page while it holds no accreditation.
 * @param {{
 *   request: HapiRequest,
 *   keys: RegistrationKeys,
 *   registration: RegistrationView,
 *   year: Year,
 *   manageLink: ManageLink | null
 * }} params
 * @returns {RegistrationViewModel}
 */
const buildRegisteredOnlyViewModel = ({
  request,
  keys,
  registration,
  year,
  manageLink
}) => ({
  ...buildRegistrationViewModel({
    request,
    keys,
    registration,
    year,
    homepagePath: registeredOnlyPath({ ...keys, year })
  }),
  accreditation: { exists: false },
  manageLink,
  prns: null,
  reapplyAccreditation: null
})

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const registrationController = {
  /**
   * @param {HapiRequest & { params: OperatorRegistrationParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { organisationNumber: number, registrationNumber } = request.params
    const keys = { organisationNumber: number, registrationNumber }

    const { registration } = await fetchRegistration({
      ...keys,
      backendToken: request.auth.credentials.backendToken
    })
    return redirectPreservingMethod(
      request,
      h,
      defaultMaterialsHomepagePath(keys, registration)
    )
  }
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const registeredOnlyYearController = {
  /**
   * @param {HapiRequest & { params: OperatorRegisteredOnlyParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const {
      organisationNumber: number,
      registrationNumber,
      year
    } = request.params
    const keys = { organisationNumber: number, registrationNumber }

    const { registration } = await fetchRegistration({
      ...keys,
      backendToken: request.auth.credentials.backendToken
    })
    const homepage = materialsHomepage(keys, registration, year)

    if (homepage === null) {
      throw notFound(
        'Registered-only year not found',
        errorCodes.registrationNotFound,
        {
          event: {
            action: 'fetch_registered_only_year',
            reason: `year=${year}`
          }
        }
      )
    }

    if (homepage.kind === LEDGER_KINDS.ACCREDITED) {
      return redirectPreservingMethod(request, h, homepage.path)
    }

    return h.view(
      VIEW,
      buildRegisteredOnlyViewModel({
        request,
        keys,
        registration,
        year,
        manageLink: toManageLink({
          keys,
          registration,
          switchedOver: manageLinkHasSwitchedOver()
        })
      })
    )
  }
}

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const controller = {
  /**
   * @param {HapiRequest & { params: OperatorAccreditationParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const {
      organisationNumber: number,
      registrationNumber,
      year
    } = request.params
    const keys = { organisationNumber: number, registrationNumber, year }
    const credentials = request.auth.credentials
    const { backendToken } = credentials

    const [{ registration }, ids] = await Promise.all([
      fetchRegistration({ ...keys, backendToken }),
      findRecordIds(keys, credentials)
    ])
    const accreditation = accreditationIn(registration, keys.year)

    const [wasteBalance, showsDecember] = await Promise.all([
      fetchAccreditationBalance({
        organisationNumber: number,
        year,
        accreditationNumber: accreditation.accreditationNumber,
        backendToken,
        logger: request.logger
      }),
      showsDecemberBalance({ keys, backendToken, logger: request.logger })
    ])

    // One reading of the clock, so the page offers one link or the other.
    const switchedOver = manageLinkHasSwitchedOver()
    // The ids stay until the registration service accepts numbers.
    const reapplyAccreditation = switchedOver
      ? null
      : buildReapplyAccreditation({
          now: new Date(),
          baseUrl: config.get('reapplyAccreditation.baseUrl'),
          organisationId: ids.organisationId,
          registrationId: ids.registrationId,
          material: ids.material,
          registrationStatus: registration.status.current,
          year
        })

    return h.view(
      VIEW,
      buildViewModel({
        request,
        keys,
        registration,
        year,
        accreditation,
        wasteBalance,
        showsDecember,
        manageLink: toManageLink({ keys, registration, switchedOver }),
        reapplyAccreditation
      })
    )
  }
}
