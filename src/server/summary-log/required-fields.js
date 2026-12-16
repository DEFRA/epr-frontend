import { LEDGER_KINDS } from '#domain/ledger-kinds.js'

/**
 * The submit response carries no year, but every summary log the backend
 * serves does, so a missing year where one is read is a contract violation.
 * @param {Year | undefined} value
 * @returns {Year}
 */
export const requiredYear = (value) => {
  if (value === undefined) {
    throw new Error('Expected year for summary log')
  }

  return value
}

/** @type {ReadonlySet<unknown>} */
const ledgerKinds = new Set(Object.values(LEDGER_KINDS))

/**
 * Logs stored before the backend stamped their ledger answer without one, and
 * the status read keeps a value failing its schema; we refuse to guess either.
 * @param {LedgerAccreditation | undefined} value
 * @returns {LedgerKind}
 */
export const requiredLedgerKind = (value) => {
  if (!ledgerKinds.has(value?.kind)) {
    throw new Error('Expected a known ledgerAccreditation for summary log')
  }

  return /** @type {LedgerKind} */ (value?.kind)
}

/**
 * @import { LedgerKind } from '#domain/ledger-kinds.js'
 * @import { Year } from '#server/common/helpers/year.js'
 * @import { LedgerAccreditation } from './types.js'
 */
