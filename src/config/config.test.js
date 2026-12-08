import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  assertOptionalHttpUrl,
  assertValidManageLinkShowFrom,
  assertValidReapplyWindow,
  assertValidReapplyWindowBound,
  config,
  isLocalEnvironment,
  isProductionEnvironment
} from './config.js'

describe('#config', () => {
  describe(isProductionEnvironment, () => {
    afterEach(() => {
      config.reset('cdpEnvironment')
    })

    it('should return true when cdpEnvironment is prod', () => {
      config.set('cdpEnvironment', 'prod')

      expect(isProductionEnvironment()).toBe(true)
    })

    it.each([
      'local',
      'infra-dev',
      'management',
      'dev',
      'test',
      'perf-test',
      'ext-test'
    ])('should return false when cdpEnvironment is %s', (env) => {
      config.set('cdpEnvironment', env)

      expect(isProductionEnvironment()).toBe(false)
    })
  })

  describe(isLocalEnvironment, () => {
    afterEach(() => {
      config.reset('cdpEnvironment')
    })

    it('should return true when cdpEnvironment is local', () => {
      config.set('cdpEnvironment', 'local')

      expect(isLocalEnvironment()).toBe(true)
    })

    it.each([
      'infra-dev',
      'management',
      'dev',
      'test',
      'perf-test',
      'ext-test',
      'prod'
    ])('should return false when cdpEnvironment is %s', (env) => {
      config.set('cdpEnvironment', env)

      expect(isLocalEnvironment()).toBe(false)
    })
  })

  describe(assertValidReapplyWindow, () => {
    it('should accept a valid non-wrapping window', () => {
      expect(() =>
        assertValidReapplyWindow({
          windowStart: '09-01T09:00',
          windowEnd: '12-31T23:59'
        })
      ).not.toThrow()
    })

    it('should accept a window whose start and end are the same instant', () => {
      expect(() =>
        assertValidReapplyWindow({
          windowStart: '09-01T09:00',
          windowEnd: '09-01T09:00'
        })
      ).not.toThrow()
    })

    it('should throw when the start is after the end', () => {
      expect(() =>
        assertValidReapplyWindow({
          windowStart: '12-01T00:00',
          windowEnd: '02-01T00:00'
        })
      ).toThrow(/must not be after/)
    })
  })

  describe(assertValidReapplyWindowBound, () => {
    it.each(['09-01T09:00', '01-01T00:00', '12-31T23:59'])(
      'should accept a valid MM-DDTHH:mm bound "%s"',
      (value) => {
        expect(() => assertValidReapplyWindowBound(value)).not.toThrow()
      }
    )

    describe('29 February (depends on the current year being a leap year)', () => {
      afterEach(() => {
        vi.useRealTimers()
      })

      it('accepts 02-29 when the current year is a leap year', () => {
        vi.setSystemTime(new Date('2028-06-01'))
        expect(() => assertValidReapplyWindowBound('02-29T00:00')).not.toThrow()
      })

      it('rejects 02-29 when the current year is not a leap year', () => {
        vi.setSystemTime(new Date('2026-06-01'))
        expect(() => assertValidReapplyWindowBound('02-29T00:00')).toThrow(
          /must name a real UK date/
        )
      })
    })

    it.each([
      '9-01T09:00',
      '09-1T09:00',
      '09-01T9:00',
      '09-01 09:00',
      '09-01T24:00',
      '09-01T09:60',
      'abc',
      ''
    ])('should throw for a malformed bound "%s"', (value) => {
      expect(() => assertValidReapplyWindowBound(value)).toThrow(
        /must be MM-DDTHH:mm/
      )
    })

    it.each([
      '13-01T09:00',
      '00-01T09:00',
      '09-31T09:00',
      '02-30T00:00',
      '04-31T00:00'
    ])(
      'should throw for a bound naming a date that does not exist "%s"',
      (value) => {
        expect(() => assertValidReapplyWindowBound(value)).toThrow(
          /must name a real UK date/
        )
      }
    )
  })

  describe(assertValidManageLinkShowFrom, () => {
    it.for(['2027-01-01T00:00', '2026-12-31T23:59', '2028-02-29T09:05'])(
      'should accept a switch-over at a real uk date-time (%s)',
      (value) => {
        expect(() => assertValidManageLinkShowFrom(value)).not.toThrow()
      }
    )

    it.for([
      '2027-02-29T00:00',
      '2027-04-31T00:00',
      '2027-13-01T00:00',
      '2027-00-01T00:00',
      '2027-01-00T00:00',
      '2027-01-01T24:00',
      '2027-01-01T09:60'
    ])(
      'should reject a switch-over that is not a real uk date-time (%s)',
      (value) => {
        expect(() => assertValidManageLinkShowFrom(value)).toThrow(
          `manageLink.showFrom must be a real UK date-time as YYYY-MM-DDTHH:mm, got "${value}"`
        )
      }
    )

    it.for(['2027-01-01', '2027-01-01T', '2027-01-01T09'])(
      'should reject a switch-over without a time (%s)',
      (value) => {
        expect(() => assertValidManageLinkShowFrom(value)).toThrow(
          /must be a real UK date-time as YYYY-MM-DDTHH:mm/
        )
      }
    )

    it.for([
      '2027-01-01T00:00:00',
      '2027-01-01T00:00Z',
      '2027-01-01T00:00+00:00',
      '2027-1-01T00:00',
      '2027-01-01T0:00',
      '01-01T00:00',
      'abc',
      ''
    ])('should reject a malformed switch-over (%s)', (value) => {
      expect(() => assertValidManageLinkShowFrom(value)).toThrow(
        /must be a real UK date-time as YYYY-MM-DDTHH:mm/
      )
    })

    it('should default the switch-over to midnight on 1 january 2027 uk time', () => {
      expect(config.get('manageLink.showFrom')).toBe('2027-01-01T00:00')
    })
  })

  describe(assertOptionalHttpUrl, () => {
    it.each([
      '',
      'http://ws2.example',
      'https://forms.example/survey?id=abc123'
    ])('should accept "%s"', (value) => {
      expect(() => assertOptionalHttpUrl(value)).not.toThrow()
    })

    it.each(['ftp://ws2.example', 'ws2.example', '   '])(
      'should throw for "%s"',
      (value) => {
        expect(() => assertOptionalHttpUrl(value)).toThrow(
          /must be empty or an http\(s\) URL/
        )
      }
    )
  })

  describe('custom formats wired into the schema', () => {
    it.each(
      /** @type {[Parameters<typeof config.reset>[0], string, RegExp][]} */ ([
        ['satisfactionSurvey.prnUrl', 'not a url', /http\(s\) URL/],
        ['satisfactionSurvey.reportUrl', 'not a url', /http\(s\) URL/],
        ['satisfactionSurvey.summaryLogUrl', 'not a url', /http\(s\) URL/],
        ['reapplyAccreditation.baseUrl', 'not a url', /http\(s\) URL/],
        ['reapplyAccreditation.windowStart', '09-31T09:00', /real UK date/],
        ['reapplyAccreditation.windowEnd', 'abc', /MM-DDTHH:mm/],
        ['manageLink.showFrom', '2027-02-29T00:00', /real UK date-time/]
      ])
    )('should reject %s = "%s" at startup', (key, value, message) => {
      config.set(key, value)

      try {
        expect(() => config.validate({ allowed: 'strict' })).toThrow(message)
      } finally {
        config.reset(key)
      }
    })
  })
})
