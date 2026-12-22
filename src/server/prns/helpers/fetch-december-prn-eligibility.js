import { backend } from '#server/common/helpers/backend-client.js'
import { prnsPath } from './prn-resource.js'

/**
 * @typedef {object} DecemberPrnEligibility
 * @property {'pool' | 'manual' | 'none'} mode - Which December Waste control this accreditation's type resolves to
 */

/**
 * Which December Waste control the accreditation's type resolves to
 * (PAE-1913). Whether it may be declared today is the December waste
 * declaration window's (see december-waste-declaration-window.js).
 * @param {AccreditationKeys} keys
 * @param {BackendToken} backendToken
 * @returns {Promise<DecemberPrnEligibility>}
 */
const fetchDecemberPrnEligibility = (keys, backendToken) =>
  backend(backendToken).get(`${prnsPath(keys)}/december-prn-eligibility`)

export { fetchDecemberPrnEligibility }

/**
 * @import { BackendToken } from '#server/common/helpers/backend-token.js'
 * @import { AccreditationKeys } from '#server/reports/helpers/report-paths.js'
 */
