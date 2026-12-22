import Boom from '@hapi/boom'

import { cadenceOf } from '../constants.js'

/**
 * Validates that the URL cadence matches the expected cadence for the
 * registration type. Accredited registrations must use monthly cadence;
 * registered-only registrations must use quarterly.
 * @param {string} cadence - The cadence from the URL params
 * @param {object | undefined} accreditation - The accreditation object (if any)
 */
export function validateCadenceForRegistration(cadence, accreditation) {
  if (cadence !== cadenceOf(accreditation)) {
    throw Boom.notFound()
  }
}
