import { yearAddressed } from '#server/common/helpers/route-params.js'

import {
  confirmGetController,
  confirmPostController
} from './confirm-controller.js'
import { notCompletedController } from './not-completed-controller.js'
import { transferredController } from './transferred-controller.js'

export { decemberPartTonneTransferPathFor } from './paths.js'

const basePath =
  '/organisations/{organisationNumber}/registrations/{registrationNumber}/accreditations/{year}/december-part-tonne-transfer'

/**
 * The operator's transfer of the December part-tonne into the non-December
 * waste balance (PAE-2385). The router registers it only while
 * `featureFlags.decemberPartTonneTransfer` is on.
 */
export const decemberPartTonneTransfer = {
  plugin: {
    name: 'decemberPartTonneTransfer',
    register(server) {
      server.route([
        yearAddressed({
          ...confirmGetController,
          method: /** @type {const} */ ('GET'),
          path: basePath
        }),
        yearAddressed({
          ...confirmPostController,
          method: /** @type {const} */ ('POST'),
          path: basePath
        }),
        yearAddressed({
          ...transferredController,
          method: /** @type {const} */ ('GET'),
          path: `${basePath}/transferred`
        }),
        yearAddressed({
          ...notCompletedController,
          method: /** @type {const} */ ('GET'),
          path: `${basePath}/not-completed`
        })
      ])
    }
  }
}

/**
 * @import { ServerRegisterPluginObject } from '@hapi/hapi'
 */
