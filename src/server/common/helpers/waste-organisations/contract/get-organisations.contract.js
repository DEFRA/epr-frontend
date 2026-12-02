import { beforeEach, describe, expect } from 'vitest'

/**
 * @import { WasteOrganisationsService } from '../port.js'
 * @import { Year } from '#server/common/helpers/year.js'
 */

export const testGetOrganisationsBehaviour = (it) => {
  describe('getOrganisations', () => {
    let service
    let registrationYear

    beforeEach(
      async (
        /** @type {{ wasteOrganisationsService: WasteOrganisationsService, registrationYear: Year }} */ {
          wasteOrganisationsService,
          registrationYear: year
        }
      ) => {
        service = wasteOrganisationsService
        registrationYear = year
      }
    )

    it('should return organisations array', async () => {
      const result = await service.getOrganisations(registrationYear)

      expect(result).toHaveProperty('organisations')
      expect(Array.isArray(result.organisations)).toBe(true)
    })

    it('should return organisations with required fields', async () => {
      const { organisations } = await service.getOrganisations(registrationYear)

      expect(organisations.length).toBeGreaterThan(0)
      expect(organisations[0]).toHaveProperty('id')
      expect(organisations[0]).toHaveProperty('name')
    })

    it('should return cloned data to prevent mutation', async () => {
      const { organisations: first } =
        await service.getOrganisations(registrationYear)
      const { organisations: second } =
        await service.getOrganisations(registrationYear)

      expect(first).not.toBe(second)
      expect(first).toStrictEqual(second)
    })
  })
}
