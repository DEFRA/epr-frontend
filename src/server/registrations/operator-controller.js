import { config } from '#config/config.js'
import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { hasWriteScope } from '#server/auth/scopes.js'
import { errorCodes } from '#server/common/enums/error-codes.js'
import { isActivityWindowOpen } from '#server/common/helpers/activity-window.js'
import { utcCalendarDate } from '#server/common/helpers/calendar-date.js'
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
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { buildRegAccredOffer } from '#server/common/helpers/reg-accred-offer/build-reg-accred-offer.js'
import {
  NO_ACTIVITY_WINDOWS,
  readActivityWindows
} from '#server/common/helpers/read-activity-windows.js'
import { redirectPreservingMethod } from '#server/common/helpers/redirect-preserving-method.js'
import {
  showsDecemberBalance,
  toDecemberBalanceBreakdown
} from '#server/common/helpers/waste-balance/december-balance.js'
import { fetchAccreditationBalance } from '#server/common/helpers/waste-balance/fetch-accreditation-balance.js'
import { getStatusClass } from '#server/organisations/helpers/status-helpers.js'
import { homePath } from '#server/organisations/home-page.js'
import { closingSoonBanners } from '#server/registrations/closing-soon-banners.js'
import { followingYear } from '#server/common/helpers/year.js'
import {
  accreditationPath,
  reportsListPath,
  summaryLogUploadPathUnder
} from '#server/reports/helpers/report-paths.js'
import { cadenceOf } from '#server/reports/constants.js'
import capitalize from 'lodash-es/capitalize.js'

/**
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { RegistrationNumber } from '#server/common/helpers/registration-number.js'
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { Accreditation, RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { RegAccredOffer, RegAccredOfferParams } from '#server/common/helpers/reg-accred-offer/build-reg-accred-offer.js'
 * @import { DecemberBalanceBreakdown } from '#server/common/helpers/waste-balance/december-balance.js'
 * @import { WasteBalance } from '#server/common/helpers/waste-balance/types.js'
 * @import { AccreditationKeys, RegistrationKeys } from '#server/reports/helpers/report-paths.js'
 * @import { ActivityWindow } from '#server/common/helpers/activity-window.js'
 * @import { ActivityWindows } from '#server/common/helpers/read-activity-windows.js'
 * @import { MaterialsHomepage } from '#server/common/helpers/organisations/registration-in-view.js'
 * @import { ClosingSoonBanner } from '#server/registrations/closing-soon-banners.js'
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
 *   closingSoonBanners: ClosingSoonBanner[];
 *   contactRegulatorUrl: string;
 *   hasSiteName: boolean;
 *   heading: string;
 *   isExporter: boolean;
 *   pageTitle: string;
 *   prns: { description: string; link: Link; manageLink: Link; title: string } | null;
 *   regAccredOffer: RegAccredOffer | null;
 *   registration: TaggedReference;
 *   reports: { link: Link };
 *   siteName: string | null;
 *   summaryLog: SummaryLogCard;
 *   wasteBalance: {
 *     availableAmount: number | null;
 *     noteTypePlural: 'PRNs' | 'PERNs';
 *     breakdown: DecemberBalanceBreakdown | null;
 *   };
 * }} RegistrationViewModel
 */

/**
 * The summary log card: the upload while the year's window is open, why not
 * once it has closed, or none where no upload is possible.
 * @typedef {(
 *   { open: true; uploadUrl: string }
 *   | { open: false; uploadsClosedMessage: string; changesInFollowingYearMessage: string | null }
 *   | null
 * )} SummaryLogCard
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
 * @param {{
 *   request: HapiRequest,
 *   keys: RegistrationKeys,
 *   registration: RegistrationView,
 *   reapply: RegAccredOfferParams['reapply']
 * }} params
 * @returns {RegAccredOffer | null}
 */
const toRegAccredOffer = ({ request, keys, registration, reapply }) => {
  const baseUrl = config.get('regAccred.baseUrl')

  return buildRegAccredOffer({
    now: new Date(),
    regAccred: {
      baseUrl: baseUrl ? new URL(baseUrl) : null,
      manageLinkShowFrom: Temporal.PlainDateTime.from(
        config.get('regAccred.manageLinkShowFrom')
      )
    },
    hasWriteScope: hasWriteScope(request.auth.credentials),
    registrationStatus: registration.status.current,
    manage: {
      organisationNumber: keys.organisationNumber,
      registrationNumber: keys.registrationNumber,
      material: registration.material
    },
    reapply
  })
}

/**
 * The year's windows, or none for a session holding no write scope: every
 * card and banner they feed is a write it cannot make.
 * @param {HapiRequest} request
 * @param {{ keys: RegistrationKeys, registration: RegistrationView, year: Year }} subject
 * @returns {Promise<ActivityWindows>}
 */
const readActivityWindowsForSession = (request, subject) =>
  hasWriteScope(request.auth.credentials)
    ? readActivityWindows({
        ...subject,
        backendToken: request.auth.credentials.backendToken,
        logger: request.logger
      })
    : Promise.resolve(NO_ACTIVITY_WINDOWS)

/**
 * No card where there is no window to upload in, including for a session
 * holding no write scope. Once the year has closed, the card points to next
 * year's summary log where the registration can upload one.
 * @param {{
 *   request: HapiRequest,
 *   keys: RegistrationKeys,
 *   registration: RegistrationView,
 *   year: Year,
 *   homepage: MaterialsHomepage | null,
 *   window: ActivityWindow | null
 * }} params
 * @returns {SummaryLogCard}
 */
const toSummaryLogCard = ({
  request,
  keys,
  registration,
  year,
  homepage,
  window
}) => {
  if (homepage === null || window === null) {
    return null
  }

  if (isActivityWindowOpen(window)) {
    return {
      open: true,
      uploadUrl: request.localiseUrl(summaryLogUploadPathUnder(homepage.path))
    }
  }

  const nextYear = followingYear(year)

  return {
    open: false,
    uploadsClosedMessage: request.t('registrations:summaryLogUploadsClosed', {
      year
    }),
    changesInFollowingYearMessage:
      materialsHomepage(keys, registration, nextYear) === null
        ? null
        : request.t('registrations:summaryLogChangesInFollowingYear', {
            nextYear
          })
  }
}

/**
 * The page's registration content, the same with or without an accreditation.
 * @param {{
 *   request: HapiRequest,
 *   keys: RegistrationKeys,
 *   registration: RegistrationView,
 *   year: Year,
 *   summaryLog: SummaryLogCard,
 *   activityWindows: ActivityWindows,
 *   accreditation: Accreditation | null
 * }} params
 * @returns {Omit<RegistrationViewModel, 'accreditation' | 'prns' | 'regAccredOffer'>}
 */
const buildRegistrationViewModel = ({
  request,
  keys,
  registration,
  year,
  summaryLog,
  activityWindows,
  accreditation
}) => {
  const { t: localise, localiseUrl } = request
  const { isExporter, noteType, noteTypePlural } =
    getNoteTypeDisplayNames(registration)
  const siteName = toSiteName(registration, localise)
  const material = getMaterialDisplayName(registration.material)

  return {
    backUrl: localiseUrl(
      homePath(keys.organisationNumber, {
        year,
        exporting: isExporter
      })
    ),
    closingSoonBanners: closingSoonBanners(
      activityWindows,
      {
        today: utcCalendarDate(new Date()),
        daysBeforeLastDay: config.get('closingSoonBanner.daysBeforeLastDay')
      },
      {
        year,
        noteType,
        noteTypePlural,
        cadence: cadenceOf(accreditation),
        localise
      }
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
    summaryLog,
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
 *   regAccredOffer: RegAccredOffer | null,
 *   summaryLog: SummaryLogCard,
 *   activityWindows: ActivityWindows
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
  regAccredOffer,
  summaryLog,
  activityWindows
}) => {
  const { noteType, noteTypePlural } = getNoteTypeDisplayNames(registration)
  const path = accreditationPath(keys)

  return {
    ...buildRegistrationViewModel({
      request,
      keys,
      registration,
      year,
      summaryLog,
      activityWindows,
      accreditation
    }),
    accreditation: toAccreditationTag(accreditation),
    prns: toPrns(
      request,
      { noteType, noteTypePlural },
      `${path}/packaging-recycling-notes`
    ),
    regAccredOffer,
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
 *   regAccredOffer: RegAccredOffer | null,
 *   summaryLog: SummaryLogCard,
 *   activityWindows: ActivityWindows
 * }} params
 * @returns {RegistrationViewModel}
 */
const buildRegisteredOnlyViewModel = ({
  request,
  keys,
  registration,
  year,
  regAccredOffer,
  summaryLog,
  activityWindows
}) => ({
  ...buildRegistrationViewModel({
    request,
    keys,
    registration,
    year,
    summaryLog,
    activityWindows,
    accreditation: null
  }),
  accreditation: { exists: false },
  prns: null,
  regAccredOffer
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

    const activityWindows = await readActivityWindowsForSession(request, {
      keys,
      registration,
      year
    })

    return h.view(
      VIEW,
      buildRegisteredOnlyViewModel({
        request,
        keys,
        registration,
        year,
        activityWindows,
        summaryLog: toSummaryLogCard({
          request,
          keys,
          registration,
          year,
          homepage,
          window: activityWindows.summaryLogUploads
        }),
        regAccredOffer: toRegAccredOffer({
          request,
          keys,
          registration,
          reapply: null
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

    const registrationKeys = { organisationNumber: number, registrationNumber }

    const [wasteBalance, showsDecember, activityWindows] = await Promise.all([
      fetchAccreditationBalance({
        organisationNumber: number,
        year,
        accreditationNumber: accreditation.accreditationNumber,
        backendToken,
        logger: request.logger
      }),
      showsDecemberBalance({ keys, backendToken, logger: request.logger }),
      readActivityWindowsForSession(request, {
        keys: registrationKeys,
        registration,
        year
      })
    ])

    const summaryLog = toSummaryLogCard({
      request,
      keys: registrationKeys,
      registration,
      year,
      homepage: materialsHomepage(registrationKeys, registration, year),
      window: activityWindows.summaryLogUploads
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
        summaryLog,
        activityWindows,
        regAccredOffer: toRegAccredOffer({
          request,
          keys,
          registration,
          // The ids stay until Reg Accred accepts numbers.
          reapply: {
            organisationId: ids.organisationId,
            registrationId: ids.registrationId,
            material: ids.material,
            year
          }
        })
      })
    )
  }
}
