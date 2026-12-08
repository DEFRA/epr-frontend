import { describe, expect, it } from 'vitest'

import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { buildRegAccredOffer } from './build-reg-accred-offer.js'

/**
 * @import { RegAccredOfferParams } from './build-reg-accred-offer.js'
 */

/** @type {NonNullable<RegAccredOfferParams['reapply']>} */
const currentYearReapply = {
  organisationId: 'org1',
  registrationId: 'reg1',
  material: 'plastic',
  year: 2026
}

/** @type {RegAccredOfferParams} */
const beforeSwitchOver = {
  now: new Date('2026-10-01T12:00:00Z'),
  regAccred: {
    baseUrl: 'https://ws2.example',
    manageLinkShowFrom: Temporal.PlainDateTime.from('2027-01-01T00:00')
  },
  hasWriteScope: true,
  registrationStatus: 'approved',
  manage: {
    organisationNumber: toOrganisationNumber('500118'),
    registrationNumber: toRegistrationNumber('R26EX5001180001PL'),
    material: 'plastic'
  },
  reapply: currentYearReapply
}

/** @type {RegAccredOfferParams} */
const fromSwitchOver = {
  ...beforeSwitchOver,
  now: new Date('2027-01-01T00:00:00Z')
}

const manage = {
  kind: 'manage',
  href: 'https://ws2.example/manage/500118/R26EX5001180001PL/plastic'
}

const notYetAvailable = { kind: 'notYetAvailable' }

/** @type {{ when: string, params: Partial<RegAccredOfferParams> }[]} */
const notOffered = [
  {
    when: 'the registration is not approved',
    params: { registrationStatus: 'created' }
  },
  { when: 'the session holds no write scope', params: { hasWriteScope: false } }
]

describe(buildRegAccredOffer, () => {
  describe('before the switch-over', () => {
    it('should offer reapplying for next year from a current-year page', () => {
      expect(buildRegAccredOffer(beforeSwitchOver)).toStrictEqual({
        kind: 'reapply',
        href: 'https://ws2.example/operator-accreditation/org1/reg1/plastic/2027',
        year: 2027
      })
    })

    it.for([
      { now: '2026-12-31T23:59:00Z', showFrom: '2027-01-01T00:00' },
      { now: '2026-07-01T08:04:00Z', showFrom: '2026-07-01T09:05' }
    ])(
      'should still offer reapplying a minute before a $showFrom switch-over',
      ({ now, showFrom }) => {
        expect(
          buildRegAccredOffer({
            ...beforeSwitchOver,
            now: new Date(now),
            regAccred: {
              ...beforeSwitchOver.regAccred,
              manageLinkShowFrom: Temporal.PlainDateTime.from(showFrom)
            }
          })
        ).toStrictEqual({
          kind: 'reapply',
          href: 'https://ws2.example/operator-accreditation/org1/reg1/plastic/2027',
          year: 2027
        })
      }
    )

    it.for([2025, 2027])(
      'should say management is not yet available from a %i page',
      (year) => {
        expect(
          buildRegAccredOffer({
            ...beforeSwitchOver,
            reapply: { ...currentYearReapply, year }
          })
        ).toStrictEqual(notYetAvailable)
      }
    )

    it('should say management is not yet available from a registered-only page', () => {
      expect(
        buildRegAccredOffer({ ...beforeSwitchOver, reapply: null })
      ).toStrictEqual(notYetAvailable)
    })

    it.for(notOffered)(
      'should say management is not yet available when $when',
      ({ params }) => {
        expect(
          buildRegAccredOffer({ ...beforeSwitchOver, ...params })
        ).toStrictEqual(notYetAvailable)
      }
    )
  })

  describe('from the switch-over', () => {
    it('should offer managing the registration from a registered-only page', () => {
      expect(
        buildRegAccredOffer({ ...fromSwitchOver, reapply: null })
      ).toStrictEqual(manage)
    })

    it.for([2026, 2027, 2028])(
      'should offer managing the registration from a %i page',
      (year) => {
        expect(
          buildRegAccredOffer({
            ...fromSwitchOver,
            reapply: { ...currentYearReapply, year }
          })
        ).toStrictEqual(manage)
      }
    )

    it.for(notOffered)('should offer nothing when $when', ({ params }) => {
      expect(buildRegAccredOffer({ ...fromSwitchOver, ...params })).toBeNull()
    })

    it('should switch over at the uk time of day in summer', () => {
      expect(
        buildRegAccredOffer({
          ...beforeSwitchOver,
          now: new Date('2026-07-01T08:05:00Z'),
          regAccred: {
            ...beforeSwitchOver.regAccred,
            manageLinkShowFrom: Temporal.PlainDateTime.from('2026-07-01T09:05')
          }
        })
      ).toStrictEqual(manage)
    })

    it('should encode each path segment', () => {
      expect(
        buildRegAccredOffer({
          ...fromSwitchOver,
          manage: {
            ...fromSwitchOver.manage,
            registrationNumber: toRegistrationNumber('R26/1')
          }
        })
      ).toStrictEqual({
        kind: 'manage',
        href: 'https://ws2.example/manage/500118/R26%2F1/plastic'
      })
    })

    it('should not double the slash after a base url ending in one', () => {
      expect(
        buildRegAccredOffer({
          ...fromSwitchOver,
          regAccred: {
            ...fromSwitchOver.regAccred,
            baseUrl: 'https://ws2.example/'
          }
        })
      ).toStrictEqual(manage)
    })
  })

  it.for([
    { params: beforeSwitchOver, offer: notYetAvailable },
    { params: fromSwitchOver, offer: null }
  ])(
    'should not link when no base url is configured ($offer)',
    ({ params, offer }) => {
      expect(
        buildRegAccredOffer({
          ...params,
          regAccred: { ...params.regAccred, baseUrl: '' }
        })
      ).toStrictEqual(offer)
    }
  )
})
