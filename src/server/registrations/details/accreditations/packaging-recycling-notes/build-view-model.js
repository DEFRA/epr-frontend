import { formatWholeNumberTonnage } from '#config/nunjucks/filters/format-tonnage.js'
import { TONNAGE_BAND_LIMIT } from '#domain/organisations/model.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { isYearOpen } from '#server/prns/helpers/closed-year.js'
import { toNoteRows } from '#server/prns/helpers/note-rows.js'
import { toPrnGroups } from '#server/prns/helpers/prn-groups.js'
import { buildListViewData } from '#server/prns/list-view-data.js'
import {
  accreditationPath,
  organisationPath,
  registrationPath
} from '#server/reports/helpers/report-paths.js'

import { toAccreditationChildPage } from '../../helpers/accreditation-child-page.js'
import { toTonnageBandRow } from '../helpers/tonnage-band-row.js'

/**
 * @import { Accreditation, OrganisationView, RegistrationView } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { PackagingRecyclingNote } from '#server/prns/helpers/prn-resource.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 * @import { Localise } from '../../helpers/types.js'
 */

const KEY = 'registrations:details:accreditation:prns'

/**
 * @param {PackagingRecyclingNote[]} notes
 * @returns {number}
 */
const totalTonnage = (notes) =>
  notes.reduce((sum, note) => sum + note.tonnage, 0)

/**
 * The band, and the tonnage counted against it. A note awaiting cancellation
 * still counts as issued until the cancellation is authorised.
 * @param {{
 *   accreditation: Accreditation,
 *   localise: Localise,
 *   notes: PackagingRecyclingNote[]
 * }} params
 * @returns {Array<{ key: string, value: string }>}
 */
const toTonnageSummaryRows = ({ accreditation, localise, notes }) => {
  const groups = toPrnGroups(notes)
  const issued = totalTonnage([
    ...groups.issued,
    ...groups.awaitingCancellation
  ])
  const awaiting = totalTonnage(groups.awaitingAuthorisation)
  const total = issued + awaiting
  const limit = TONNAGE_BAND_LIMIT[accreditation.prnIssuance.tonnageBand]

  return [
    toTonnageBandRow({ accreditation, localise }),
    {
      key: localise(`${KEY}:tonnageSummary:issuedSubtotal`),
      value: formatWholeNumberTonnage(issued)
    },
    {
      key: localise(`${KEY}:tonnageSummary:awaitingAuthorisation`),
      value: formatWholeNumberTonnage(awaiting)
    },
    {
      key: localise(`${KEY}:tonnageSummary:potentialTotal`),
      value:
        limit === null
          ? formatWholeNumberTonnage(total)
          : localise(`${KEY}:tonnageSummary:potentialTotalWithRemaining`, {
              total: formatWholeNumberTonnage(total),
              remaining: formatWholeNumberTonnage(limit - total)
            })
    }
  ]
}

/**
 * An accreditation's notes, read-only.
 *
 * The tabs and their four tables come from `buildListViewData`, the operator's
 * own builder, so a note reads identically to either audience. Only the page
 * furniture differs: this page carries a caption, breadcrumbs and a back link
 * to the accreditation, and none of the operator's balance banner, create
 * button or inset copy.
 * @param {{
 *   request: HapiRequest,
 *   keys: AccreditationKeys,
 *   organisation: OrganisationView,
 *   registration: RegistrationView,
 *   accreditation: Accreditation,
 *   packagingRecyclingNotes: PackagingRecyclingNote[]
 * }} params
 */
export const buildViewModel = ({
  request,
  keys,
  organisation,
  registration,
  accreditation,
  packagingRecyclingNotes
}) => {
  const { t: localise, localiseUrl } = request
  const { noteTypePlural } = getNoteTypeDisplayNames(registration)
  const heading = localise(`${KEY}:listHeading`, {
    noteTypePlural,
    year: keys.year
  })

  const list = buildListViewData(request, {
    keys,
    registration,
    ...toNoteRows(packagingRecyclingNotes),
    yearOpen: isYearOpen(accreditation)
  })

  return {
    ...list,
    // Regulator pages walk back by breadcrumbs, so the operator's link goes.
    backUrl: null,
    ...toAccreditationChildPage({
      heading,
      localise,
      localiseUrl,
      organisationName: organisation.displayName,
      registrationNumber: keys.registrationNumber,
      accreditationNumber: accreditation.accreditationNumber,
      paths: {
        organisation: organisationPath(keys),
        registration: registrationPath(keys),
        accreditation: accreditationPath(keys)
      }
    }),
    // Three strings in the operator's set address the person who created the
    // notes, so a regulator gets their own. Everything else is shared.
    cancelHint: null,
    noPrnsCreatedText: localise(`${KEY}:none`, { noteTypePlural }),
    noCancelledText: localise(`${KEY}:noneCancelled`, { noteTypePlural }),
    tonnageSummaryRows: toTonnageSummaryRows({
      accreditation,
      localise,
      notes: packagingRecyclingNotes
    })
  }
}
