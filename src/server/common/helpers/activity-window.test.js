import { config } from '#config/config.js'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { ACTIVITY_WINDOW_STATUS } from '#server/common/enums/activity-window-status.js'
import { MEDIA_TYPES } from '#server/common/helpers/backend-client.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toCalendarDate } from '#server/common/helpers/calendar-date.js'
import { createMockLogger } from '#server/common/test-helpers/logger-helper.js'
import { test } from '#vite/fixtures/server.js'

import {
  closingSoonFrom,
  findActivityWindow,
  findTimedActivityWindow,
  isActivityWindowClosingSoon,
  isBackendRefusal,
  isBackendRefusalWithCode,
  readActivityWindowOrNone
} from './activity-window.js'

const path = '/organisations/500001/registrations/R26ER5001180114PL/things/2026'
const windowUrl = `${config.get('eprBackendUrl')}${path}`
const address = { path, type: 'thingWindows' }
const backendToken = toBackendToken('mock-token')

/**
 * @param {Record<string, unknown>} attributes
 * @param {string} [type]
 */
const windowDocument = (attributes, type = 'thingWindows') =>
  HttpResponse.json(
    { data: { type, id: '500001/R26ER5001180114PL/2026', attributes } },
    { headers: { 'content-type': MEDIA_TYPES.jsonApi } }
  )

const open = { status: 'open', period: { to: '2027-02-27' } }
const closed = {
  status: 'closed',
  reason: 'deadlinePassed',
  period: { to: '2027-02-27' }
}

describe(findActivityWindow, () => {
  test('finds an open window, asking for JSON:API', async ({ msw }) => {
    /** @type {(string | null)[]} */
    const accepts = []
    msw.use(
      http.get(windowUrl, ({ request }) => {
        accepts.push(request.headers.get('accept'))
        return windowDocument(open)
      })
    )

    await expect(
      findActivityWindow(address, backendToken)
    ).resolves.toStrictEqual(open)
    expect(accepts).toStrictEqual([MEDIA_TYPES.jsonApi])
  })

  test('finds a closed window with its reason', async ({ msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(closed)))

    await expect(
      findActivityWindow(address, backendToken)
    ).resolves.toStrictEqual(closed)
  })

  test('finds no window where the backend has none', async ({ msw }) => {
    msw.use(
      http.get(
        windowUrl,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    await expect(findActivityWindow(address, backendToken)).resolves.toBeNull()
  })

  test('fails on a backend fault', async ({ msw }) => {
    msw.use(
      http.get(
        windowUrl,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    await expect(
      findActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.internalServerError }
    })
  })

  test.for(
    /** @type {[string, Record<string, unknown>][]} */ ([
      ['a closed window with no reason', { ...open, status: 'closed' }],
      ['an open window with a reason', { ...open, reason: 'deadlinePassed' }],
      ['a window with an unknown status', { ...open, status: 'upcoming' }],
      [
        'a last day that is not a date',
        { ...open, period: { to: '27/02/2027' } }
      ],
      [
        'a last day that is not a real day',
        { ...open, period: { to: '2027-02-31' } }
      ]
    ])
  )('fails on %s', async ([, attributes], { msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(attributes)))

    await expect(
      findActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
  })

  test('fails on another kind of window', async ({ msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(open, 'otherWindows')))

    await expect(
      findActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
  })
})

describe(findTimedActivityWindow, () => {
  test('finds a window with the instant it closes', async ({ msw }) => {
    const timed = {
      ...open,
      period: { to: '2027-01-31', closesAt: '2027-01-31T23:30:00.000Z' }
    }
    msw.use(http.get(windowUrl, () => windowDocument(timed)))

    await expect(
      findTimedActivityWindow(address, backendToken)
    ).resolves.toStrictEqual(timed)
  })

  test('fails on a window that does not say when it closes', async ({
    msw
  }) => {
    msw.use(http.get(windowUrl, () => windowDocument(open)))

    await expect(
      findTimedActivityWindow(address, backendToken)
    ).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
  })
})

describe(isBackendRefusal, () => {
  test.each([
    [
      'is a refusal answered as JSON:API errors',
      { errors: [{ code: 'thing-closed' }] },
      true
    ],
    ['is not a refusal with no errors', { errors: [] }, false],
    ['is not an error answered with a message', { message: 'Conflict' }, false],
    ['is not an error with no body', undefined, false]
  ])('%s', (_, payload, expected) => {
    expect(isBackendRefusal({ output: { payload } })).toBe(expected)
  })
})

describe(isBackendRefusalWithCode, () => {
  const code = 'thing-closed'

  test.each([
    ['matches the refusal with that code', { errors: [{ code }] }, true],
    ['does not match another code', { errors: [{ code: 'other' }] }, false],
    ['does not match a refusal with no errors', { message: 'Conflict' }, false],
    ['does not match a refusal with no body', undefined, false]
  ])('%s', (_, payload, expected) => {
    expect(isBackendRefusalWithCode({ output: { payload } }, code)).toBe(
      expected
    )
  })
})

describe(readActivityWindowOrNone, () => {
  const failureLog = {
    message: 'Failed to read the thing window',
    event: { action: 'read_thing_window', reason: 'year=2026' }
  }

  test('reads the window', async ({ msw }) => {
    msw.use(http.get(windowUrl, () => windowDocument(open)))
    const logger = createMockLogger()

    await expect(
      readActivityWindowOrNone(address, { backendToken, logger }, failureLog)
    ).resolves.toStrictEqual(open)
    expect(logger.warn).not.toHaveBeenCalled()
  })

  test('leaves a window the backend does not have as none', async ({ msw }) => {
    msw.use(
      http.get(
        windowUrl,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )
    const logger = createMockLogger()

    await expect(
      readActivityWindowOrNone(address, { backendToken, logger }, failureLog)
    ).resolves.toBeNull()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  test('leaves a window it cannot read as none, logging a warning', async ({
    msw
  }) => {
    msw.use(
      http.get(
        windowUrl,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )
    const logger = createMockLogger()

    await expect(
      readActivityWindowOrNone(address, { backendToken, logger }, failureLog)
    ).resolves.toBeNull()
    expect(logger.warn).toHaveBeenCalledWith({
      ...failureLog,
      err: expect.any(Error)
    })
  })
})

describe(isActivityWindowClosingSoon, () => {
  const openUntil31January = {
    status: ACTIVITY_WINDOW_STATUS.OPEN,
    period: { to: toCalendarDate('2027-01-31') }
  }
  const closedOn31January = {
    status: ACTIVITY_WINDOW_STATUS.CLOSED,
    reason: 'deadlinePassed',
    period: { to: toCalendarDate('2027-01-31') }
  }

  it.each([
    [
      'is not closing soon 15 days before the last day',
      openUntil31January,
      '2027-01-16',
      false
    ],
    [
      'is closing soon 14 days before the last day',
      openUntil31January,
      '2027-01-17',
      true
    ],
    ['is closing soon on the last day', openUntil31January, '2027-01-31', true],
    [
      'is not closing soon once the window has closed',
      closedOn31January,
      '2027-02-01',
      false
    ]
  ])('%s', (_title, window, today, closingSoon) => {
    expect(
      isActivityWindowClosingSoon(/** @type {ActivityWindow} */ (window), {
        today: toCalendarDate(today),
        daysBeforeLastDay: 14
      })
    ).toBe(closingSoon)
  })
})

describe(closingSoonFrom, () => {
  it('names the day the given number of days before the last day', () => {
    expect(
      closingSoonFrom(
        {
          status: ACTIVITY_WINDOW_STATUS.OPEN,
          period: { to: toCalendarDate('2027-01-31') }
        },
        14
      )
    ).toBe('2027-01-17')
  })
})

/**
 * @import { ActivityWindow } from './activity-window.js'
 */
