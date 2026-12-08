import { describe, expect, it } from 'vitest'

import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { buildRegAccredLink } from './build-reg-accred-link.js'

/**
 * @import { RegAccredLinkParams } from './build-reg-accred-link.js'
 */

/** @type {NonNullable<RegAccredLinkParams['reapply']>} */
const currentYearReapply = {
  organisationId: 'org1',
  registrationId: 'reg1',
  material: 'plastic',
  year: 2026
}

/** @type {RegAccredLinkParams} */
const beforeSwitchOver = {
  now: new Date('2026-10-01T12:00:00Z'),
  regAccred: {
    baseUrl: 'https://ws2.example',
    manageLinkShowFrom: '2027-01-01T00:00'
  },
  registrationStatus: 'approved',
  manage: {
    organisationNumber: toOrganisationNumber('500118'),
    registrationNumber: toRegistrationNumber('R26EX5001180001PL'),
    material: 'plastic'
  },
  reapply: currentYearReapply
}

/** @type {RegAccredLinkParams} */
const fromSwitchOver = {
  ...beforeSwitchOver,
  now: new Date('2027-01-01T00:00:00Z')
}

describe(buildRegAccredLink, () => {
  describe('before the switch-over', () => {
    it('should link to reapply for next year from a current-year page', () => {
      expect(buildRegAccredLink(beforeSwitchOver)).toStrictEqual({
        kind: 'reapply',
        href: 'https://ws2.example/operator-accreditation/org1/reg1/plastic/2027',
        year: 2027
      })
    })

    it.for([2025, 2027])('should not link from a %i page', (year) => {
      expect(
        buildRegAccredLink({
          ...beforeSwitchOver,
          reapply: { ...currentYearReapply, year }
        })
      ).toBeNull()
    })

    it('should not link from a registered-only page', () => {
      expect(
        buildRegAccredLink({ ...beforeSwitchOver, reapply: null })
      ).toBeNull()
    })
  })

  describe('from the switch-over', () => {
    it('should link to manage the registration on any page', () => {
      expect(
        buildRegAccredLink({ ...fromSwitchOver, reapply: null })
      ).toStrictEqual({
        kind: 'manage',
        href: 'https://ws2.example/manage/500118/R26EX5001180001PL/plastic'
      })
    })

    it('should switch over at midnight uk time in summer', () => {
      expect(
        buildRegAccredLink({
          ...beforeSwitchOver,
          now: new Date('2026-07-01T08:05:00Z'),
          regAccred: {
            ...beforeSwitchOver.regAccred,
            manageLinkShowFrom: '2026-07-01T09:05'
          }
        })?.kind
      ).toBe('manage')
    })

    it('should encode each path segment', () => {
      expect(
        buildRegAccredLink({
          ...fromSwitchOver,
          manage: {
            ...fromSwitchOver.manage,
            registrationNumber: toRegistrationNumber('R26/1')
          }
        })?.href
      ).toBe('https://ws2.example/manage/500118/R26%2F1/plastic')
    })
  })

  it.for([beforeSwitchOver, fromSwitchOver])(
    'should not link when the registration is not approved ($now)',
    (params) => {
      expect(
        buildRegAccredLink({ ...params, registrationStatus: 'created' })
      ).toBeNull()
    }
  )

  it.for([beforeSwitchOver, fromSwitchOver])(
    'should not link when no base url is configured ($now)',
    (params) => {
      expect(
        buildRegAccredLink({
          ...params,
          regAccred: { ...params.regAccred, baseUrl: '' }
        })
      ).toBeNull()
    }
  )

  it('should not double the slash after a base url ending in one', () => {
    expect(
      buildRegAccredLink({
        ...fromSwitchOver,
        regAccred: {
          ...fromSwitchOver.regAccred,
          baseUrl: 'https://ws2.example/'
        }
      })?.href
    ).toBe('https://ws2.example/manage/500118/R26EX5001180001PL/plastic')
  })
})
