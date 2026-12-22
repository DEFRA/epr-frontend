import { readsAsARegulator } from '#server/auth/reads-as-a-regulator.js'
import { yearAddressed } from '#server/common/helpers/route-params.js'
import { controller as regulatorListController } from '#server/registrations/details/accreditations/packaging-recycling-notes/controller.js'

import { actionController } from './action-controller.js'
import {
  cancelGetController,
  cancelPostController
} from './cancel-controller.js'
import { cancelledController } from './cancelled-controller.js'
import { controller } from './controller.js'
import { createdController } from './created-controller.js'
import {
  deleteGetController,
  deletePostController
} from './delete-controller.js'
import {
  discardGetController,
  discardPostController
} from './discard-controller.js'
import {
  answerIssuingWindowClosed,
  onlyWhileIssuingWindowOpen
} from './helpers/issuing-window-closed.js'
import { issueController } from './issue-controller.js'
import { issuedController } from './issued-controller.js'
import { listController } from './list-controller.js'
import { postController } from './post-controller.js'
import { viewController, viewPostController } from './view-controller.js'

const basePath =
  '/organisations/{organisationNumber}/registrations/{registrationNumber}/accreditations/{year}/packaging-recycling-notes'

/**
 * One address, two audiences (PAE-1930). Only this route forks; with
 * `featureFlags.regulatorAccess` off every session gets the operator's list.
 * @satisfies {Partial<HapiServerRoute<HapiRequest>>}
 */
const listRoute = {
  /**
   * @param {HapiRequest & { params: PrnListParams }} request
   * @param {ResponseToolkit} h
   */
  handler(request, h) {
    return readsAsARegulator(request.auth.credentials)
      ? regulatorListController.handler(request, h)
      : listController.handler(request, h)
  }
}

export const prns = {
  plugin: {
    name: 'prns',
    register(server) {
      const routes = [
        {
          ...listRoute,
          method: 'GET',
          path: basePath
        },
        onlyWhileIssuingWindowOpen({
          ...controller,
          method: 'GET',
          path: `${basePath}/create`
        }),
        {
          ...postController,
          method: 'POST',
          path: `${basePath}/create`
        },
        {
          ...actionController,
          method: 'GET',
          path: `${basePath}/{prnId}`
        },
        {
          ...viewController,
          method: 'GET',
          path: `${basePath}/{prnId}/view`
        },
        {
          ...viewPostController,
          method: 'POST',
          path: `${basePath}/{prnId}/view`
        },
        {
          ...createdController,
          method: 'GET',
          path: `${basePath}/{prnId}/created`
        },
        onlyWhileIssuingWindowOpen({
          ...deleteGetController,
          method: 'GET',
          path: `${basePath}/{prnId}/delete`
        }),
        {
          ...deletePostController,
          method: 'POST',
          path: `${basePath}/{prnId}/delete`
        },
        onlyWhileIssuingWindowOpen({
          ...discardGetController,
          method: 'GET',
          path: `${basePath}/{prnId}/discard`
        }),
        {
          ...discardPostController,
          method: 'POST',
          path: `${basePath}/{prnId}/discard`
        },
        onlyWhileIssuingWindowOpen({
          ...cancelGetController,
          method: 'GET',
          path: `${basePath}/{prnId}/cancel`
        }),
        {
          ...cancelPostController,
          method: 'POST',
          path: `${basePath}/{prnId}/cancel`
        },
        {
          ...cancelledController,
          method: 'GET',
          path: `${basePath}/{prnId}/cancelled`
        },
        {
          ...issueController,
          method: 'POST',
          path: `${basePath}/{prnId}/issue`
        },
        {
          ...issuedController,
          method: 'GET',
          path: `${basePath}/{prnId}/issued`
        }
      ]

      server.route(routes.map(yearAddressed))

      server.ext({
        type: 'onPreResponse',
        method: answerIssuingWindowClosed,
        options: {
          sandbox: 'plugin',
          // Before boom-error-logger, or it logs the refusal as an error
          // before this answers it.
          before: ['boom-error-logger', '@hapi/yar']
        }
      })
    }
  }
}

/**
 * @import { ResponseToolkit, ServerRegisterPluginObject } from '@hapi/hapi'
 * @import { HapiRequest, HapiServerRoute } from '#server/common/hapi-types.js'
 * @import { PrnListParams } from './helpers/session-types.js'
 */
