import { REGISTRATION_STATUS } from '#domain/organisations/model.js'
import { formatUkDateTime } from '#server/common/helpers/format-time.js'

/**
 * @import { Material, RegistrationStatus } from '#domain/organisations/model.js'
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { RegistrationNumber } from '#server/common/helpers/registration-number.js'
 */

/** @typedef {{ href: string }} ManageLink */

/**
 * Whether the manage link has replaced the reapply link. `showFrom` is a UK
 * wall-clock `YYYY-MM-DDTHH:mm`, so it compares as a string against now in UK
 * time - both zero-padded - with no parsing and no offset to get wrong.
 * @param {Date} now
 * @param {string} showFrom
 */
export const hasSwitchedOver = (now, showFrom) =>
  formatUkDateTime(now) >= showFrom

/**
 * The link to WS2's "Manage your registration and accreditation" page, or
 * `null` when the operator should not be offered it. No year guard: WS2's page
 * always shows the current year, whichever year's page links to it.
 * @param {{
 *   baseUrl: string;
 *   organisationNumber: OrganisationNumber;
 *   registrationNumber: RegistrationNumber;
 *   material: Material;
 *   registrationStatus: RegistrationStatus;
 * }} params
 * @returns {ManageLink | null}
 */
export const buildManageLink = ({
  baseUrl,
  organisationNumber,
  registrationNumber,
  material,
  registrationStatus
}) => {
  if (
    // No base URL means WS2 is not wired up for this environment yet.
    !baseUrl ||
    // WS2's manage page 404s for a registration that is not approved.
    registrationStatus !== REGISTRATION_STATUS.APPROVED
  ) {
    return null
  }

  const path = `/manage/${encodeURIComponent(organisationNumber)}/${encodeURIComponent(registrationNumber)}/${encodeURIComponent(material)}`

  return { href: new URL(path, baseUrl).href }
}
