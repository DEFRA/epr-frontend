const KEY = 'registrations:details:accreditation'

/**
 * @import { Accreditation } from '#server/common/helpers/organisations/organisation-view.js'
 * @import { Localise } from '../../helpers/types.js'
 */

/**
 * @param {{ accreditation: Accreditation, localise: Localise }} params
 * @returns {{ key: string, value: string }}
 */
export const toTonnageBandRow = ({ accreditation, localise }) => ({
  key: localise(`${KEY}:summary:tonnageBand`),
  value: localise(
    `${KEY}:tonnageBands:${accreditation.prnIssuance.tonnageBand}`
  )
})
