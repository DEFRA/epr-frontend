import { decemberPartTonneTransferPathFor } from '#server/december-part-tonne-transfer/index.js'
import { fetchRequiredAccreditation } from '#server/common/helpers/organisations/fetch-registration-with-accreditation.js'
import { getNoteTypeDisplayNames } from '#server/common/helpers/prns/registration-helpers.js'
import { readDecemberPool } from '#server/common/helpers/waste-balance/december-balance.js'
import { toWasteBalancePanel } from '#server/common/helpers/waste-balance/waste-balance-panel.js'
import { fetchPackagingRecyclingNotes } from './helpers/fetch-packaging-recycling-notes.js'
import { toAccreditationKeys } from './helpers/fetch-prn-context.js'
import { fetchPrnWasteBalance } from './helpers/fetch-prn-waste-balance.js'
import { toNoteRows } from './helpers/note-rows.js'
import { isIssuingWindowClosed } from './issuing-window.js'
import { buildListViewData } from './list-view-data.js'

/** @satisfies {Partial<HapiServerRoute<HapiRequest>>} */
export const listController = {
  /**
   * @param {HapiRequest & { params: PrnListParams }} request
   * @param {ResponseToolkit} h
   */
  async handler(request, h) {
    const keys = toAccreditationKeys(request.params)
    const { backendToken } = request.auth.credentials

    const { registration, accreditation } = await fetchRequiredAccreditation(
      keys,
      backendToken
    )

    const [wasteBalance, prns, decemberPool, issuingWindowClosed] =
      await Promise.all([
        fetchPrnWasteBalance({
          keys,
          accreditationNumber: accreditation.accreditationNumber,
          backendToken,
          logger: request.logger
        }),
        fetchPackagingRecyclingNotes(keys, backendToken),
        readDecemberPool({ keys, backendToken, logger: request.logger }),
        isIssuingWindowClosed(keys, backendToken)
      ])

    const viewData = buildListViewData(request, {
      keys,
      registration,
      ...toNoteRows(prns),
      issuingWindowClosed
    })

    return h.view('prns/list', {
      ...viewData,
      wasteBalance: toWasteBalancePanel({
        wasteBalance,
        decemberPool,
        issuingWindowClosed,
        noteTypePlural: getNoteTypeDisplayNames(registration).noteTypePlural,
        year: keys.year,
        localise: request.t,
        transferPath: decemberPartTonneTransferPathFor(
          request,
          keys,
          accreditation
        )
      })
    })
  }
}

/**
 * @import { ResponseToolkit } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnListParams } from './helpers/session-types.js'
 */
