import { afterEach, describe, it, expect } from 'vitest'
import {
  assertOptionalHttpUrl,
  assertValidManageLinkShowFrom,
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

  describe(assertValidManageLinkShowFrom, () => {
    it('should accept a uk wall-clock date-time', () => {
      expect(() =>
        assertValidManageLinkShowFrom('2027-01-01T00:00')
      ).not.toThrow()
    })

    it.for(['2027-02-29T00:00', '2027-01-01T00:00Z', 'abc'])(
      'should reject a switch-over that is not a uk wall-clock date-time (%s)',
      (value) => {
        expect(() => assertValidManageLinkShowFrom(value)).toThrow(
          `regAccred.manageLinkShowFrom must be a UK date-time such as 2027-01-01T00:00, got "${value}"`
        )
      }
    )

    it('should default the switch-over to midnight on 1 january 2027 uk time', () => {
      expect(config.get('regAccred.manageLinkShowFrom')).toBe(
        '2027-01-01T00:00'
      )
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
        ['regAccred.baseUrl', 'not a url', /http\(s\) URL/],
        [
          'regAccred.manageLinkShowFrom',
          '2027-02-29T00:00',
          /must be a UK date-time/
        ]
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
