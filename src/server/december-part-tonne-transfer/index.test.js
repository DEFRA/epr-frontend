import { describe, expect } from 'vitest'

import { statusCodes } from '#server/common/constants/status-codes.js'
import { it } from '#vite/fixtures/server.js'

import { confirmUrl, operator } from './test-helpers/transfer-fixtures.js'

describe('the December part-tonne transfer while the feature is off', () => {
  it.for([
    { page: 'confirmation', url: confirmUrl },
    { page: 'Transfer complete', url: `${confirmUrl}/transferred` },
    { page: 'cannot be completed', url: `${confirmUrl}/not-completed` }
  ])('serves no $page page', async ({ url }, { server }) => {
    const { statusCode } = await server.inject({
      method: 'GET',
      url,
      auth: operator
    })

    expect(statusCode).toBe(statusCodes.notFound)
  })
})
