import { getYear } from 'date-fns'

import { REGISTRATION_STATUS } from '#domain/organisations/model.js'
import { UK_TIME_ZONE } from '#server/common/helpers/format-time.js'
import { path } from '#server/common/helpers/url-path.js'

/**
 * @import { AppliedForMaterial, Material, RegistrationStatus } from '#domain/organisations/model.js'
 * @import { OrganisationNumber } from '#server/common/helpers/organisation-number.js'
 * @import { RegistrationNumber } from '#server/common/helpers/registration-number.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */

/**
 * @typedef {(
 *   { kind: 'manage'; href: string }
 *   | { kind: 'notYetAvailable' }
 *   | { kind: 'reapply'; href: string; year: number }
 * )} RegAccredOffer
 */

/**
 * @typedef {{
 *   hasWriteScope: boolean;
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
 *     year: Year;
 *   } | null;
 *   regAccred: { baseUrl: URL | null; manageLinkShowFrom: Temporal.PlainDateTime };
 *   registrationStatus: RegistrationStatus;
 * }} RegAccredOfferParams
 */

/**
 * `showFrom` is a UK wall-clock date-time, so it names a different instant in
 * GMT and BST.
 * @param {Date} now
 * @param {Temporal.PlainDateTime} showFrom
 */
const hasSwitchedOver = (now, showFrom) =>
  Temporal.Instant.compare(
    now.toTemporalInstant(),
    showFrom.toZonedDateTime(UK_TIME_ZONE).toInstant()
  ) >= 0

/**
 * @param {URL} baseUrl
 * @param {RegAccredOfferParams['manage']} manage
 * @returns {RegAccredOffer}
 */
const manageOffer = (
  baseUrl,
  { organisationNumber, registrationNumber, material }
) => ({
  kind: 'manage',
  href: new URL(
    path`/manage/${organisationNumber}/${registrationNumber}/${material}`,
    baseUrl
  ).href
})

/**
 * @param {URL} baseUrl
 * @param {NonNullable<RegAccredOfferParams['reapply']>} reapply
 * @returns {RegAccredOffer}
 */
const reapplyOffer = (
  baseUrl,
  { organisationId, registrationId, material, year }
) => {
  const nextYear = year + 1

  return {
    kind: 'reapply',
    href: new URL(
      path`/operator-accreditation/${organisationId}/${registrationId}/${material}/${nextYear}`,
      baseUrl
    ).href,
    year: nextYear
  }
}

/**
 * From the switch-over, the manage link or nothing. Before, the reapply link
 * from a current-year page, or "not yet available".
 * @param {RegAccredOfferParams} params
 * @returns {RegAccredOffer | null}
 */
export const buildRegAccredOffer = ({
  now,
  regAccred: { baseUrl, manageLinkShowFrom },
  hasWriteScope,
  registrationStatus,
  manage,
  reapply
}) => {
  const canLink =
    baseUrl !== null &&
    hasWriteScope &&
    registrationStatus === REGISTRATION_STATUS.APPROVED

  if (hasSwitchedOver(now, manageLinkShowFrom)) {
    return canLink ? manageOffer(baseUrl, manage) : null
  }

  return canLink && reapply?.year === getYear(now)
    ? reapplyOffer(baseUrl, reapply)
    : { kind: 'notYetAvailable' }
}
