import { getYear } from 'date-fns'

import { REGISTRATION_STATUS } from '#domain/organisations/model.js'
import { UK_TIME_ZONE } from '#server/common/helpers/format-time.js'
import { path } from '#server/common/helpers/url-path.js'

/**
 * @import { AppliedForMaterial, Material, RegistrationStatus } from '#domain/organisations/model.js'
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { RegistrationNumber } from '#server/common/helpers/registration-number.js'
 */

/**
 * @typedef {(
 *   { kind: 'manage'; href: string }
 *   | { kind: 'reapply'; href: string; year: number }
 * )} RegAccredLink
 */

/**
 * @typedef {{
 *   manage: {
 *     material: Material;
 *     organisationNumber: OrganisationNumber;
 *     registrationNumber: RegistrationNumber;
 *   };
 *   now: Date;
 *   reapply: {
 *     material: AppliedForMaterial;
 *     organisationId: string;
 *     registrationId: string;
 *     year: number;
 *   } | null;
 *   regAccred: { baseUrl: string; manageLinkShowFrom: string };
 *   registrationStatus: RegistrationStatus;
 * }} RegAccredLinkParams
 */

/**
 * `showFrom` is a UK wall-clock date-time, so it names a different instant in
 * GMT and BST.
 * @param {Date} now
 * @param {string} showFrom
 */
const hasSwitchedOver = (now, showFrom) =>
  Temporal.Instant.compare(
    Temporal.Instant.fromEpochMilliseconds(now.getTime()),
    Temporal.PlainDateTime.from(showFrom)
      .toZonedDateTime(UK_TIME_ZONE)
      .toInstant()
  ) >= 0

/**
 * The link into Reg Accred from a registration page, or `null` when the
 * operator should not be offered one. From the switch-over it is the manage
 * page, on any year's page: Reg Accred shows the current year whichever page
 * links to it. Before, it is reapplying for next year, from a current-year
 * accredited page only.
 * @param {RegAccredLinkParams} params
 * @returns {RegAccredLink | null}
 */
export const buildRegAccredLink = ({
  now,
  regAccred: { baseUrl, manageLinkShowFrom },
  registrationStatus,
  manage,
  reapply
}) => {
  if (!baseUrl || registrationStatus !== REGISTRATION_STATUS.APPROVED) {
    return null
  }

  if (hasSwitchedOver(now, manageLinkShowFrom)) {
    const { organisationNumber, registrationNumber, material } = manage

    return {
      kind: 'manage',
      href: new URL(
        path`/manage/${organisationNumber}/${registrationNumber}/${material}`,
        baseUrl
      ).href
    }
  }

  if (!reapply || reapply.year !== getYear(now)) {
    return null
  }

  const { organisationId, registrationId, material } = reapply
  const year = reapply.year + 1

  return {
    kind: 'reapply',
    href: new URL(
      path`/operator-accreditation/${organisationId}/${registrationId}/${material}/${year}`,
      baseUrl
    ).href,
    year
  }
}
