import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { getIssuedToOrgDisplayName } from '#server/common/helpers/waste-organisations/get-issued-to-org-display-name.js'
import { buildAccreditationRows } from './helpers/build-accreditation-rows.js'
import {
  buildPrnCoreRows,
  buildPrnIssuerRows,
  buildStatusRow
} from './helpers/build-prn-detail-rows.js'
import { JOURNEY } from '#server/common/helpers/metrics/constants.js'
import { metrics } from '#server/common/helpers/metrics/index.js'
import {
  fetchPrnContext,
  toAccreditationKeys
} from './helpers/fetch-prn-context.js'
import { isIssuingWindowClosed } from './issuing-window.js'
import { getStatusConfig } from './helpers/get-status-config.js'
import { getMaterialDisplayName } from '#server/common/helpers/materials/get-display-material.js'
import { prnStatuses } from '#server/common/constants/statuses.js'

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const actionController = {
  /**
   * @param {HapiRequest & { params: PrnDetailParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const { t: localise } = request
    const [
      { organisation, registration, accreditation, prn, basePath, prnId },
      issuingWindowClosed
    ] = await Promise.all([
      fetchPrnContext(request),
      isIssuingWindowClosed(
        toAccreditationKeys(request.params),
        request.auth.credentials.backendToken
      )
    ])

    const recipientDisplayName = getIssuedToOrgDisplayName(
      prn.issuedToOrganisation
    )

    const viewData = buildActionViewData({
      accreditation,
      basePath,
      issuingWindowClosed,
      localise,
      organisation,
      prn,
      prnId,
      recipientDisplayName,
      registration,
      request
    })

    if (viewData.issueButton) {
      await metrics.journey.start(request, JOURNEY.issuePrn, prnId)
    }

    return h.view('prns/action', viewData)
  }
}

/**
 * Builds the complete view data for the action page
 * @param {{
 *   accreditation: Accreditation,
 *   basePath: string,
 *   issuingWindowClosed: boolean,
 *   localise: Localise,
 *   organisation: OrganisationView,
 *   prn: PackagingRecyclingNote,
 *   prnId: string,
 *   recipientDisplayName: string,
 *   registration: RegistrationView,
 *   request: HapiRequest
 * }} params
 */
function buildActionViewData({
  accreditation,
  basePath,
  issuingWindowClosed,
  localise,
  organisation,
  prn,
  prnId,
  recipientDisplayName,
  registration,
  request
}) {
  const { noteType } = getNoteTypeDisplayNames(registration)
  const displayMaterial = getMaterialDisplayName(registration.material)
  const isNotDraft = prn.status !== prnStatuses.draft
  const statusConfig = getStatusConfig(prn.status, localise)

  const prnDetailRows = buildActionPrnDetailRows({
    prn,
    localise,
    noteType,
    statusConfig,
    isNotDraft,
    recipientDisplayName,
    organisation
  })

  const accreditationRows = buildAccreditationRows({
    registration,
    accreditation,
    displayMaterial,
    localise
  })

  const viewData = {
    pageTitle: `${noteType} ${prn.prnNumber ?? prn.id}`,
    heading: localise(`prns:noteName:${noteType}`),
    insetText: localise('prns:action:insetText', { noteType }),
    viewLink: {
      text: localise('prns:action:viewLink', { noteType }),
      href: request.localiseUrl(`${basePath}/${prnId}/view`)
    },
    prnDetailsHeading: localise('prns:details:heading', { noteType }),
    prnDetailRows,
    accreditationDetailsHeading: localise('prns:accreditationDetailsHeading'),
    accreditationRows,
    backUrl: request.localiseUrl(basePath),
    ...buildActionButtons({
      prn,
      localise,
      noteType,
      request,
      basePath,
      prnId,
      issuingWindowClosed
    }),
    returnLink: {
      href: request.localiseUrl(basePath),
      text: localise('prns:action:returnLink', { noteType })
    }
  }

  addErrorSummaryIfNeeded(viewData, request.query.error, localise)

  return viewData
}

/**
 * Builds the action buttons based on PRN status
 */
function buildActionButtons({
  prn,
  localise,
  noteType,
  request,
  basePath,
  prnId,
  issuingWindowClosed
}) {
  const offersIssueAndDelete =
    !issuingWindowClosed && prn.status === prnStatuses.awaitingAuthorisation
  const offersCancel =
    !issuingWindowClosed && prn.status === prnStatuses.awaitingCancellation

  return {
    issueButton: offersIssueAndDelete
      ? {
          text: localise('prns:action:issueButton', { noteType }),
          action: request.localiseUrl(`${basePath}/${prnId}/issue`)
        }
      : null,
    deleteButton: offersIssueAndDelete
      ? {
          text: localise('prns:action:deleteLink', { noteType }),
          href: request.localiseUrl(`${basePath}/${prnId}/delete`)
        }
      : null,
    cancelButton: offersCancel
      ? {
          text: localise('prns:action:cancelButton', { noteType }),
          href: request.localiseUrl(`${basePath}/${prnId}/cancel`)
        }
      : null
  }
}

/**
 * Adds error summary to view data if an error query param is present
 */
function addErrorSummaryIfNeeded(viewData, errorType, localise) {
  const errorMessageKey = {
    issue_failed: 'prns:issueFailedError'
  }[errorType]

  if (errorMessageKey) {
    viewData.errors = {}
    viewData.errorSummary = {
      title: localise('prns:errorSummaryTitle'),
      list: [{ text: localise(errorMessageKey) }]
    }
  }
}

/**
 * Builds the PRN/PERN details rows for the action page
 */
function buildActionPrnDetailRows({
  prn,
  localise,
  noteType,
  statusConfig,
  isNotDraft,
  recipientDisplayName,
  organisation
}) {
  const rows = [
    {
      key: { text: localise('prns:details:numberLabel', { noteType }) },
      value: { text: prn.prnNumber || '' }
    }
  ]

  if (isNotDraft) {
    rows.push(buildStatusRow(localise, statusConfig))
  }

  rows.push(
    ...buildPrnCoreRows(prn, localise, recipientDisplayName),
    ...buildPrnIssuerRows(prn, localise, {
      issuerName: organisation.displayName
    })
  )

  return rows
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { Localise } from '../common/hapi-types.js'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { Accreditation, OrganisationView, RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { PackagingRecyclingNote } from './helpers/prn-resource.js'
 * @import { PrnDetailParams } from './helpers/session-types.js'
 */
