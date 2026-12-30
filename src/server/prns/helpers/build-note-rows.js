import { prnStatuses } from '#server/common/constants/statuses.js'
import { formatDate } from '#server/common/helpers/format-date.js'
import { getMaterialDisplayName } from '#server/common/helpers/materials/get-display-material.js'
import { siteLineOf } from '#server/common/helpers/organisations/site-name.js'
import { buildStatusRow } from './build-prn-detail-rows.js'
import { getStatusConfig, statusMeaningOf } from './get-status-config.js'

/**
 * @import { Localise } from '#server/common/hapi-types.js'
 * @import { Accreditation, RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { PackagingRecyclingNote } from './prn-resource.js'
 */

/**
 * @param {string} label
 * @param {string} text
 */
const row = (label, text) => ({ key: { text: label }, value: { text } })

/**
 * The note view's two tables, in the order RPD shows them.
 * @param {{
 *   prn: PackagingRecyclingNote,
 *   noteType: 'PRN' | 'PERN',
 *   registration: RegistrationView,
 *   accreditation: Accreditation,
 *   issuerName: string,
 *   recipientDisplayName: string,
 *   localise: Localise
 * }} params
 */
export const buildNoteRows = ({
  prn,
  noteType,
  registration,
  accreditation,
  issuerName,
  recipientDisplayName,
  localise
}) => {
  const statusMeaning = statusMeaningOf(prn.status, noteType, localise)
  const siteLine = siteLineOf(registration)

  return {
    statusRows: [
      ...(prn.status === prnStatuses.draft
        ? []
        : [buildStatusRow(localise, getStatusConfig(prn.status, localise))]),
      ...(statusMeaning === null
        ? []
        : [row(localise('prns:note:statusMeaningLabel'), statusMeaning)]),
      row(localise('prns:issuedByLabel'), issuerName),
      ...(siteLine === null
        ? []
        : [row(localise('prns:reprocessingSiteAddressLabel'), siteLine)]),
      row(localise('prns:note:authorisedByLabel'), prn.issuedBy?.name ?? ''),
      row(localise('prns:positionLabel'), prn.issuedBy?.position ?? ''),
      row(
        localise('prns:accreditationNumberLabel'),
        accreditation.accreditationNumber
      )
    ],
    detailRows: [
      row(
        localise('prns:note:dateIssuedLabel'),
        prn.issuedAt ? formatDate(prn.issuedAt) : ''
      ),
      row(
        localise('prns:decemberWasteLabel'),
        localise(
          prn.isDecemberWaste ? 'prns:decemberWasteYes' : 'prns:decemberWasteNo'
        )
      ),
      row(
        localise('prns:materialLabel'),
        getMaterialDisplayName(registration.material)
      ),
      row(localise('prns:note:recyclingProcessLabel'), prn.processToBeUsed),
      row(localise('prns:tonnageLabel'), String(prn.tonnage)),
      row(localise('prns:issuedToLabel'), recipientDisplayName),
      row(
        localise('prns:note:issuerNoteLabel'),
        prn.notes || localise('prns:notProvided')
      )
    ]
  }
}
