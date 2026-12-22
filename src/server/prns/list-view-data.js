import { hasWriteScope } from '#server/auth/scopes.js'
import { cssClasses } from '#server/common/constants/css-classes.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { formatDateShort } from '#server/common/helpers/format-date.js'
import { getStatusConfig } from '#server/prns/helpers/get-status-config.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'
import { prnsPath } from './helpers/prn-resource.js'

/** @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js' */
/** @import { PrnStatus } from '#server/common/constants/statuses.js' */
/** @import { Year } from '#server/common/helpers/year.js' */

/**
 * @param {{
 *   t: (key: string, params?: object) => string,
 *   localiseUrl: (url: string) => string,
 *   auth: { credentials?: { scope?: string[] } | null }
 * }} request
 * @param {{
 *   keys: AccreditationKeys,
 *   registration: { wasteProcessingType: string },
 *   prns: object[],
 *   cancellationPrns?: object[],
 *   issuedPrns?: object[],
 *   cancelledPrns?: object[],
 *   hasCreatedPrns?: boolean,
 *   issuingWindowClosed: boolean
 * }} options
 */
export function buildListViewData(
  request,
  {
    keys,
    registration,
    prns,
    cancellationPrns = [],
    issuedPrns = [],
    cancelledPrns = [],
    hasCreatedPrns,
    issuingWindowClosed
  }
) {
  const { t: localise } = request
  const { noteType, noteTypePlural } = getNoteTypeDisplayNames(registration)
  const canWrite =
    hasWriteScope(request.auth.credentials) && !issuingWindowClosed

  const buildAwaiting = (prnList) =>
    buildAwaitingTable(request, {
      keys,
      prns: prnList,
      localise,
      canWrite,
      issuingWindowClosed
    })

  const buildDetail = (prnList, i18nPrefix) =>
    buildDetailTable(request, {
      keys,
      prns: prnList,
      localise,
      noteType,
      i18nPrefix
    })

  return {
    ...buildListLabels(localise, {
      noteType,
      noteTypePlural,
      year: keys.year,
      issuingWindowClosed
    }),
    backUrl: request.localiseUrl(accreditationPath(keys)),
    createLink: issuingWindowClosed
      ? null
      : {
          href: request.localiseUrl(`${prnsPath(keys)}/create`),
          text: localise('prns:list:createLink', { noteType })
        },
    hasCreatedPrns,
    table: buildAwaiting(prns),
    cancellationTable: buildAwaiting(cancellationPrns),
    issuedTable: buildDetail(issuedPrns, 'issuedTable'),
    cancelledTable: buildDetail(cancelledPrns, 'cancelledTable')
  }
}

/**
 * Once the year's issuing window has closed, the awaiting tables list notes
 * that can no longer be actioned, so they are named for what they were.
 * @param {(key: string, params?: object) => string} localise
 * @param {{ noteType: string, noteTypePlural: string, year: Year, issuingWindowClosed: boolean }} params
 */
function buildListLabels(
  localise,
  { noteType, noteTypePlural, year, issuingWindowClosed }
) {
  const title = localise('prns:list:pageTitle', { noteTypePlural, year })
  const awaitingKey = issuingWindowClosed
    ? 'prns:list:issuingWindowClosed'
    : 'prns:list'
  return {
    pageTitle: title,
    heading: title,
    selectHeading: localise('prns:list:selectHeading', { noteType }),
    noPrnsCreatedText: localise('prns:list:noPrnsCreated', { noteTypePlural }),
    tabs: {
      awaitingAction: localise(`${awaitingKey}:tabs:awaitingAction`),
      issued: localise('prns:list:tabs:issued'),
      cancelled: localise('prns:list:tabs:cancelled')
    },
    cancelHint: issuingWindowClosed
      ? null
      : localise('prns:list:cancelHint', { noteType }),
    awaitingAuthorisationHeading: localise(
      `${awaitingKey}:awaitingAuthorisationHeading`,
      { noteTypePlural, year }
    ),
    awaitingCancellationHeading: localise(
      `${awaitingKey}:awaitingCancellationHeading`,
      { noteTypePlural, year }
    ),
    noPrnsText: localise('prns:list:noPrns'),
    noIssuedText: localise('prns:list:noIssuedPrns', { noteTypePlural }),
    issuedHeading: localise('prns:list:issuedHeading', { noteTypePlural }),
    cancelledHeading: localise('prns:list:cancelledHeading', {
      noteTypePlural
    }),
    noCancelledText: localise('prns:list:noCancelledPrns', { noteTypePlural })
  }
}

/**
 * The awaiting-action table. Its action link opens the page that issues or
 * cancels a note, so a session holding no write scope is sent to the note's
 * read page instead. An awaiting note appears in no other table, so an empty
 * cell would leave that session able to see the note listed and unable to open
 * it. The link is assembled here rather than in the template, so the template
 * scan that hides write controls cannot see it and the decision has to be made
 * at this call site.
 * @param {{ localiseUrl: (url: string) => string }} request
 * @param {{
 *   keys: AccreditationKeys,
 *   prns: Array<{
 *     id: string,
 *     recipient: string,
 *     createdAt: string,
 *     tonnage?: number | null,
 *     status: PrnStatus,
 *     isDecemberWaste: boolean
 *   }>,
 *   localise: (key: string, params?: object) => string,
 *   canWrite: boolean,
 *   issuingWindowClosed: boolean
 * }} options
 */
function buildAwaitingTable(
  request,
  { keys, prns, localise, canWrite, issuingWindowClosed }
) {
  const head = [
    {
      text: localise('prns:list:table:recipientHeading'),
      classes: cssClasses.wrap.breakWord
    },
    { text: localise('prns:list:table:dateHeading') },
    { text: localise('prns:list:table:tonnageHeading') },
    { text: localise('prns:decemberWasteLabel') },
    { text: localise('prns:list:table:statusHeading') },
    issuingWindowClosed
      ? { text: localise('prns:list:issuingWindowClosed:actionHeading') }
      : {
          html: `<span class="govuk-visually-hidden">${localise('prns:list:table:actionHeading')}</span>`
        }
  ]

  const selectText = localise('prns:list:table:selectText')
  const viewText = localise('prns:list:table:viewText')
  const viewLinkTarget = issuingWindowClosed
    ? ' target="_blank" rel="noopener noreferrer"'
    : ''

  const dataRows = prns.map((prn) => {
    const notePath = `${prnsPath(keys)}/${prn.id}`
    const actionUrl = request.localiseUrl(notePath)
    const viewUrl = request.localiseUrl(`${notePath}/view`)
    return [
      { text: prn.recipient, classes: cssClasses.wrap.breakWord },
      { text: formatDateShort(prn.createdAt) },
      { text: prn.tonnage },
      { text: buildDecemberWasteText(prn.isDecemberWaste, localise) },
      { html: buildStatusTagHtml(prn.status, localise) },
      canWrite
        ? {
            html: `<a href="${actionUrl}" class="govuk-link">${selectText}</a>`
          }
        : {
            html: `<a href="${viewUrl}" class="govuk-link"${viewLinkTarget}>${viewText}</a>`
          }
    ]
  })

  if (dataRows.length === 0) {
    return { head, rows: [] }
  }

  const totalTonnage = prns.reduce((sum, prn) => sum + (prn.tonnage ?? 0), 0)
  const totalRow = [
    {
      text: localise('prns:list:table:totalLabel'),
      classes: cssClasses.fontWeight.bold
    },
    { text: '' },
    { text: totalTonnage, classes: cssClasses.fontWeight.bold },
    { text: '' },
    { text: '' },
    { text: '' }
  ]

  return { head, rows: [...dataRows, totalRow] }
}

function buildDetailTable(
  request,
  { keys, prns, localise, noteType, i18nPrefix }
) {
  const headings = {
    prnNumber: localise(`prns:list:${i18nPrefix}:noteNumberHeading`, {
      noteType
    }),
    recipient: localise(`prns:list:${i18nPrefix}:recipientHeading`),
    dateIssued: localise(`prns:list:${i18nPrefix}:dateIssuedHeading`),
    tonnage: localise(`prns:list:${i18nPrefix}:tonnageHeading`),
    decemberWaste: localise('prns:decemberWasteLabel'),
    status: localise(`prns:list:${i18nPrefix}:statusHeading`),
    action: localise(`prns:list:${i18nPrefix}:actionHeading`)
  }

  const selectText = localise(`prns:list:${i18nPrefix}:selectText`)

  const rows = prns.map((prn) => {
    const viewUrl = request.localiseUrl(`${prnsPath(keys)}/${prn.id}/view`)
    return [
      { text: prn.prnNumber },
      { text: prn.recipient, classes: cssClasses.wrap.breakWord },
      { text: formatDateShort(prn.issuedAt) },
      { text: prn.tonnage ?? 0 },
      { text: buildDecemberWasteText(prn.isDecemberWaste, localise) },
      { html: buildStatusTagHtml(prn.status, localise) },
      {
        html: `<a href="${viewUrl}" class="govuk-link" target="_blank" rel="noopener noreferrer">${selectText}</a>`
      }
    ]
  })

  if (rows.length === 0) {
    return { headings, rows: [] }
  }

  const totalTonnage = prns.reduce((sum, prn) => sum + (prn.tonnage ?? 0), 0)
  const totalRow = [
    {
      text: localise('prns:list:table:totalLabel'),
      classes: cssClasses.fontWeight.bold
    },
    { text: '' },
    { text: '' },
    { text: totalTonnage, classes: cssClasses.fontWeight.bold },
    { text: '' },
    { text: '' },
    { text: '' }
  ]

  return { headings, rows: [...rows, totalRow] }
}

/**
 * @param {boolean} isDecemberWaste
 * @param {(key: string) => string} localise
 * @returns {string}
 */
function buildDecemberWasteText(isDecemberWaste, localise) {
  return localise(
    isDecemberWaste ? 'prns:decemberWasteYes' : 'prns:decemberWasteNo'
  )
}

/**
 * Build govukTag HTML for status display
 * @param {PrnStatus} status
 * @param {(key: string) => string} localise
 * @returns {string}
 */
export function buildStatusTagHtml(status, localise) {
  const statusConfig = getStatusConfig(status, localise)
  return `<strong class="govuk-tag ${statusConfig.class}">${statusConfig.text}</strong>`
}
