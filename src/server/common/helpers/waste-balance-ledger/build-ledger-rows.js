import {
  formatSignedTonnage,
  formatTonnage
} from '#config/nunjucks/filters/format-tonnage.js'
import { cssClasses } from '#server/common/constants/css-classes.js'
import { escapeHtml } from '#server/common/helpers/escape-html.js'
import { buildActionLinkHtml } from '#server/reports/helpers/build-action-link-html.js'
import { buildSummaryLogCsvDownloadPath } from '#server/summary-log/csv-download-controller.js'
import { buildSummaryLogDownloadPath } from '#server/summary-log/download-controller.js'

import { LEDGER_EVENT_KIND, SYSTEM_ACTOR_ID } from './ledger-event-kinds.js'
import { formatLedgerTimestamp } from './format-ledger-timestamp.js'

/**
 * @import { LedgerEvent, WasteBalanceTransferEvent } from './fetch-ledger-events.js'
 */

/**
 * @typedef {(key: string, options?: Record<string, string>) => string} Localise
 */

/**
 * @typedef {{ classes?: string, format?: string } & (
 *   { text: string } | { html: string }
 * )} TableCell
 */

/**
 * The kinds the page has copy for. It is a list of strings to test a wire
 * value against, so it is typed as such rather than as the literal union: a
 * kind the backend adds later is a `string` this list simply does not hold.
 * @type {readonly string[]}
 */
const EVENT_KINDS = Object.freeze(Object.values(LEDGER_EVENT_KIND))

/**
 * The name the page gives an event. A kind the backend adds later has no copy
 * here, so it reads as itself rather than as a missing copy key.
 * @param {{ kind: string, localise: Localise, noteType: 'PRN' | 'PERN' }} params
 * @returns {string}
 */
const eventName = ({ kind, localise, noteType }) =>
  EVENT_KINDS.includes(kind)
    ? localise(`waste-balance-ledger:events.${kind}`, { noteType })
    : kind

/**
 * What a transfer moved and between which waste balances. The Tonnage column
 * states what an event moved the available balance by, which a transfer does
 * not move, so the amount is stated here instead.
 * @param {{ transfer: WasteBalanceTransferEvent['transfer'], localise: Localise }} params
 * @returns {string}
 */
const transferMoved = ({ transfer, localise }) =>
  localise('waste-balance-ledger:transferMoved', {
    tonnage: formatTonnage(transfer.tonnage),
    from: localise(`waste-balance-ledger:wasteBalances.${transfer.from}`),
    to: localise(`waste-balance-ledger:wasteBalances.${transfer.to}`)
  })

/**
 * The line beneath the event's name: the number of the note it concerns where
 * that note has one, or what a transfer moved.
 * @param {{ event: LedgerEvent, localise: Localise }} params
 * @returns {string | null | undefined}
 */
const eventDetail = ({ event, localise }) =>
  event.transfer
    ? transferMoved({ transfer: event.transfer, localise })
    : event.prn?.prnNumber

/**
 * What the event concerns: its name, and beneath it the number of the note it
 * concerns or what a transfer moved.
 *
 * The cell carries markup only where there is a second line to carry. An event
 * with nothing beneath its name stays a text cell, escaped by the table macro
 * rather than here.
 * @param {{
 *   event: LedgerEvent,
 *   localise: Localise,
 *   noteType: 'PRN' | 'PERN'
 * }} params
 * @returns {TableCell}
 */
const eventCell = ({ event, localise, noteType }) => {
  const name = eventName({ kind: event.kind, localise, noteType })
  const detail = eventDetail({ event, localise })

  if (!detail) {
    return { text: name }
  }

  return { html: `${escapeHtml(name)}<br>\n${escapeHtml(detail)}` }
}

/**
 * Where one note lives. The note id is read off the backend and goes straight
 * into an href, so it is encoded rather than trusted to be URL-safe.
 * @param {{ accreditationPath: string, prnId: string }} params
 * @returns {string}
 */
const notePath = ({ accreditationPath, prnId }) =>
  `${accreditationPath}/packaging-recycling-notes/${encodeURIComponent(prnId)}/view`

/**
 * The notes the ledger shows the cancellation of. Cancelling a note before it
 * is issued deletes it, and a deleted note can no longer be read, so its
 * events are the ones with nothing behind them to open.
 * @param {LedgerEvent[]} events
 * @returns {Set<string>}
 */
const notesCancelledBeforeIssue = (events) =>
  new Set(
    events.flatMap((event) =>
      event.prn && event.kind === LEDGER_EVENT_KIND.prnCreationCancelled
        ? [event.prn.id]
        : []
    )
  )

/**
 * The action the row offers. A row has a note to open only where the event
 * concerns one, the ledger is addressed by the accreditation that note lives
 * under, and the note is still there to read; every other row's cell is empty
 * rather than linking at nothing.
 *
 * Where several rows concern one note, they lead to the same place and read
 * the same, which is what a reader following any of them should expect. Every
 * link reads alike to the eye, so each carries a visually-hidden name for the
 * note it opens: its number, or - for a note still awaiting issue, which has
 * none - when the event happened, that being the only other thing on the row
 * that tells it apart.
 * @param {{
 *   accreditationPath?: string,
 *   cancelledBeforeIssue: Set<string>,
 *   event: LedgerEvent,
 *   localise: Localise,
 *   localiseUrl: (path: string) => string,
 *   offersCsvDownloads: boolean,
 *   offersDownloads: boolean,
 *   registrationPath: string
 * }} params
 * @returns {TableCell}
 */
const actionCell = ({
  accreditationPath,
  cancelledBeforeIssue,
  event,
  localise,
  localiseUrl,
  offersCsvDownloads,
  offersDownloads,
  registrationPath
}) => {
  const empty = { text: '', classes: cssClasses.textAlign.right }

  // Answered before the note rules: a submission has no accreditation.
  if (offersDownloads && event.summaryLog) {
    const fileIds = { registrationPath, fileId: event.summaryLog.id }
    const submittedAt = formatLedgerTimestamp(event.createdAt)

    // The workbook comes first: the journey tests read the cell's first
    // anchor and expect the submission as the operator sent it.
    return {
      html: [
        buildActionLinkHtml(
          localise('waste-balance-ledger:actionDownload'),
          localiseUrl(buildSummaryLogDownloadPath(fileIds)),
          submittedAt
        ),
        ...(offersCsvDownloads
          ? [
              buildActionLinkHtml(
                localise('waste-balance-ledger:actionDownloadCsv'),
                localiseUrl(buildSummaryLogCsvDownloadPath(fileIds)),
                submittedAt
              )
            ]
          : [])
      ].join('<br>\n'),
      classes: cssClasses.textAlign.right
    }
  }

  if (
    !event.prn ||
    !accreditationPath ||
    cancelledBeforeIssue.has(event.prn.id)
  ) {
    return empty
  }

  const url = localiseUrl(notePath({ accreditationPath, prnId: event.prn.id }))

  return {
    html: buildActionLinkHtml(
      localise('waste-balance-ledger:actionView'),
      url,
      event.prn.prnNumber ?? formatLedgerTimestamp(event.createdAt)
    ),
    classes: cssClasses.textAlign.right
  }
}

/**
 * What the event moved the available balance by, signed, and the copy for
 * nothing where it moved it by nothing: issuing a note settles an amount that
 * was already held back, and accepting or rejecting one settles nothing at all.
 * @param {{ balance: LedgerEvent['balance'], localise: Localise }} params
 * @returns {string}
 */
const movementOf = ({ balance, localise }) => {
  const movement = balance.closing.available - balance.opening.available

  return movement === 0
    ? localise('waste-balance-ledger:table.noMovement')
    : formatSignedTonnage(movement)
}

/**
 * The movement and the closing balance, or no cells at all for a ledger that
 * holds no balance - the columns are absent from it, not empty.
 * @param {{
 *   balance: LedgerEvent['balance'],
 *   holdsABalance: boolean,
 *   localise: Localise
 * }} params
 * @returns {TableCell[]}
 */
const balanceCells = ({ balance, holdsABalance, localise }) =>
  holdsABalance
    ? [
        { text: movementOf({ balance, localise }), format: 'numeric' },
        { text: formatTonnage(balance.closing.available), format: 'numeric' }
      ]
    : []

/**
 * A regulator sees every actor in full. The backfill writes as a machine, so
 * the page names the system rather than the job that ran.
 *
 * Only the id is certain, so each of the name and the email can be the whole
 * answer. An actor that carries neither reads as an empty cell, which says
 * less than the page would like but never says something untrue.
 * @param {{ createdBy: LedgerEvent['createdBy'], localise: Localise }} params
 * @returns {string}
 */
const actorName = ({ createdBy, localise }) => {
  if (createdBy.id === SYSTEM_ACTOR_ID) {
    return localise('waste-balance-ledger:systemActor')
  }

  const { email, name } = createdBy

  if (name && email) {
    return `${name} (${email})`
  }

  return name ?? email ?? ''
}

/**
 * Builds the table rows of the waste balance ledger, newest event first.
 *
 * The ledger reads as a running account of the available balance: what each
 * event moved, and what it left. The total behind the available amount moves
 * on its own schedule and is not part of that account.
 *
 * The address the ledger was read from is passed in whole, because a row links
 * out to the note behind it and a note lives under an accreditation. The
 * registered-only partition is addressed without one, so it has nothing to
 * link at.
 *
 * `holdsABalance` false drops both balance columns. The template's headings
 * follow the same flag, so a caller passing it must set it there too.
 *
 * `offersDownloads` is for the regulator pages: only a regulator may fetch a
 * summary log, so only their rows offer one. `offersCsvDownloads` adds the
 * records beside the workbook, and is off until its flag is lit.
 * @param {{
 *   accreditationPath?: string,
 *   events: LedgerEvent[],
 *   holdsABalance?: boolean,
 *   localise: Localise,
 *   localiseUrl: (path: string) => string,
 *   noteType: 'PRN' | 'PERN',
 *   offersCsvDownloads?: boolean,
 *   offersDownloads?: boolean,
 *   registrationPath: string
 * }} params
 * @returns {TableCell[][]}
 */
export const buildLedgerRows = ({
  accreditationPath,
  events,
  holdsABalance = true,
  localise,
  localiseUrl,
  noteType,
  offersCsvDownloads = false,
  offersDownloads = false,
  registrationPath
}) => {
  const cancelledBeforeIssue = notesCancelledBeforeIssue(events)

  return [...events].reverse().map((event) => [
    { text: formatLedgerTimestamp(event.createdAt) },
    eventCell({ event, localise, noteType }),
    ...balanceCells({ balance: event.balance, holdsABalance, localise }),
    { text: actorName({ createdBy: event.createdBy, localise }) },
    actionCell({
      accreditationPath,
      cancelledBeforeIssue,
      event,
      localise,
      localiseUrl,
      offersCsvDownloads,
      offersDownloads,
      registrationPath
    })
  ])
}
