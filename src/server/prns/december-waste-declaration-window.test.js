import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { config } from '#config/config.js'
import { statusCodes } from '#server/common/constants/status-codes.js'
import { toBackendToken } from '#server/common/helpers/backend-token.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'
import {
  answersDecemberWasteDeclarationWindow,
  declarationsClosedRefusal
} from '#server/common/test-helpers/december-waste-declaration-window.js'
import { issuingWindowClosedRefusal } from '#server/common/test-helpers/prn-issuing-window.js'
import { test } from '#vite/fixtures/server.js'

import {
  decemberWasteDeclarationWindowAddress,
  isDecemberWasteDeclarationsClosedRefusal,
  isDecemberWasteDeclarationWindowOpen
} from './december-waste-declaration-window.js'

const keys = {
  organisationNumber: toOrganisationNumber('500001'),
  registrationNumber: toRegistrationNumber('R26ER5001180114PL')
}
const accreditationKeys = { ...keys, year: toYear(2026) }
const path =
  '/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/packaging-recycling-notes/december-waste-declaration-window'
const backendToken = toBackendToken('mock-token')

describe(decemberWasteDeclarationWindowAddress, () => {
  it('addresses the window beside the accreditation’s PRNs', () => {
    expect(
      decemberWasteDeclarationWindowAddress({ keys, year: toYear(2026) })
    ).toStrictEqual({ type: 'decemberWasteDeclarationWindows', path })
  })
})

describe(isDecemberWasteDeclarationWindowOpen, () => {
  test('is open when the backend serves an open window', async ({ msw }) => {
    const requests = answersDecemberWasteDeclarationWindow(msw)

    await expect(
      isDecemberWasteDeclarationWindowOpen(accreditationKeys, backendToken)
    ).resolves.toBe(true)
    expect(requests.map((url) => new URL(url).pathname)).toStrictEqual([path])
  })

  test('is closed when the backend serves a closed window', async ({ msw }) => {
    answersDecemberWasteDeclarationWindow(msw, { status: 'closed' })

    await expect(
      isDecemberWasteDeclarationWindowOpen(accreditationKeys, backendToken)
    ).resolves.toBe(false)
  })

  test('is closed when the accreditation has no window', async ({ msw }) => {
    answersDecemberWasteDeclarationWindow(msw, { found: false })

    await expect(
      isDecemberWasteDeclarationWindowOpen(accreditationKeys, backendToken)
    ).resolves.toBe(false)
  })

  test('throws when the window cannot be read', async ({ msw }) => {
    msw.use(
      http.get(
        `${config.get('eprBackendUrl')}${path}`,
        () =>
          new HttpResponse(null, { status: statusCodes.internalServerError })
      )
    )

    await expect(
      isDecemberWasteDeclarationWindowOpen(accreditationKeys, backendToken)
    ).rejects.toThrow(/500 Internal Server Error/)
  })
})

describe(isDecemberWasteDeclarationsClosedRefusal, () => {
  it('recognises the december-waste-declarations-closed refusal', () => {
    expect(
      isDecemberWasteDeclarationsClosedRefusal(declarationsClosedRefusal())
    ).toBe(true)
  })

  it('ignores another refusal', () => {
    expect(
      isDecemberWasteDeclarationsClosedRefusal(issuingWindowClosedRefusal())
    ).toBe(false)
  })
})
