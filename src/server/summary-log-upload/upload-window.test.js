import { describe, expect, it } from 'vitest'

import { LEDGER_KINDS } from '#domain/ledger-kinds.js'
import { toOrganisationNumber } from '#server/common/helpers/organisation-number.js'
import { toRegistrationNumber } from '#server/common/helpers/registration-number.js'
import { toYear } from '#server/common/helpers/year.js'

import {
  summaryLogUploadWindowAddress,
  summaryLogUploadWindowGate
} from './upload-window.js'

const keys = {
  organisationNumber: toOrganisationNumber('500001'),
  registrationNumber: toRegistrationNumber('R26ER5001180114PL')
}

describe(summaryLogUploadWindowAddress, () => {
  it('addresses the registered-only window beside its upload', () => {
    expect(
      summaryLogUploadWindowAddress({
        keys,
        year: toYear(2026),
        kind: LEDGER_KINDS.REGISTERED_ONLY
      })
    ).toStrictEqual({
      type: 'summaryLogUploadWindows',
      path: '/organisations/500001/registrations/R26ER5001180114PL/summary-log-upload-windows/2026'
    })
  })

  it('addresses the accredited window beside its upload', () => {
    expect(
      summaryLogUploadWindowAddress({
        keys,
        year: toYear(2026),
        kind: LEDGER_KINDS.ACCREDITED
      })
    ).toStrictEqual({
      type: 'summaryLogUploadWindows',
      path: '/organisations/500001/registrations/R26ER5001180114PL/accreditations/2026/summary-log-upload-window'
    })
  })
})

describe(summaryLogUploadWindowGate, () => {
  it('names the year and kind of upload a closed window refuses', () => {
    expect(
      summaryLogUploadWindowGate(
        { keys, year: toYear(2026), kind: LEDGER_KINDS.ACCREDITED },
        'start_summary_log_upload'
      ).event
    ).toStrictEqual({
      action: 'start_summary_log_upload',
      reason: 'year=2026 kind=accredited'
    })
  })
})
