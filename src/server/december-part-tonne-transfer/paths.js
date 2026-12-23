import { config } from '#config/config.js'
import { hasWriteScope } from '#server/auth/scopes.js'
import { isAccreditationApproved } from '#server/common/helpers/organisations/accreditation-helpers.js'
import { accreditationPath } from '#server/reports/helpers/report-paths.js'

/**
 * @import { HapiRequest } from '#server/common/hapi-types.js'
 * @import { Accreditation } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */

/**
 * @param {{ params: AccreditationKeys }} request
 * @returns {AccreditationKeys}
 */
export const accreditationKeysOf = ({
  params: { organisationNumber, registrationNumber, year }
}) => ({ organisationNumber, registrationNumber, year })

/**
 * The confirmation page, which its form posts back to.
 * @param {AccreditationKeys} keys
 */
export const confirmPath = (keys) =>
  `${accreditationPath(keys)}/december-part-tonne-transfer`

/** @param {AccreditationKeys} keys */
export const transferredPath = (keys) => `${confirmPath(keys)}/transferred`

/** @param {AccreditationKeys} keys */
export const notCompletedPath = (keys) => `${confirmPath(keys)}/not-completed`

/**
 * Where the waste balance panel links to, or null where this session or
 * accreditation may not transfer. The panel offers the link only while the
 * PRN issuing and December waste windows are open.
 * @param {HapiRequest} request
 * @param {AccreditationKeys} keys
 * @param {Pick<Accreditation, 'status'>} accreditation
 * @returns {string | null}
 */
export const decemberPartTonneTransferPathFor = (
  request,
  keys,
  accreditation
) =>
  config.get('featureFlags.decemberPartTonneTransfer') &&
  hasWriteScope(request.auth.credentials) &&
  isAccreditationApproved(accreditation)
    ? request.localiseUrl(confirmPath(keys))
    : null
