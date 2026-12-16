import Boom from '@hapi/boom'
import { describe, expect, it } from 'vitest'

import { uploadsClosedRefusal } from '#server/common/test-helpers/summary-log-upload-window.js'

import { whileUploadWindowOpen } from './upload-window-closed.js'

const closedPage = () => 'closed page'

describe(whileUploadWindowOpen, () => {
  it('answers the write while the window is open', async () => {
    await expect(
      whileUploadWindowOpen(async () => 'written', closedPage)
    ).resolves.toBe('written')
  })

  it('answers the closed page once the backend refuses because uploads have closed', async () => {
    await expect(
      whileUploadWindowOpen(async () => {
        throw uploadsClosedRefusal()
      }, closedPage)
    ).resolves.toBe('closed page')
  })

  it('rethrows any other refusal', async () => {
    const conflict = Boom.conflict('Upload conflict')

    await expect(
      whileUploadWindowOpen(async () => {
        throw conflict
      }, closedPage)
    ).rejects.toBe(conflict)
  })
})
