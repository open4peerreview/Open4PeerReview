// Server side only. The one place pages and server actions get the coordinator API from.
import type { CoordinatorApi } from './api'
import { createMockApi } from './mock'
import { createFixtures } from './mock/fixtures'
import type { ModelData } from './model'

const notImplemented = new Proxy({} as CoordinatorApi, {
  get: (_target, name) => name === 'then' ? undefined : async () => ({
    ok: false, error: { code: 'NOT_IMPLEMENTED', message: 'The coordinator dashboard is not available yet.' },
  }),
})

// Kept on globalThis so dev reloads do not reset the sample data.
const store = globalThis as typeof globalThis & { __coordinatorMock?: ModelData }

/** Sample data runs only when asked for, and never on the production site. */
export function getCoordinatorApi(): CoordinatorApi {
  if (process.env.COORDINATOR_API === 'mock' && process.env.VERCEL_ENV !== 'production') {
    store.__coordinatorMock ??= createFixtures()
    return createMockApi({ db: store.__coordinatorMock, userId: process.env.COORDINATOR_MOCK_USER || 'jordan' })
  }
  return notImplemented
}
