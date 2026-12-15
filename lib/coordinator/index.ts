// Server side only. The one place pages and server actions get the coordinator API from.
import { createClient } from '@/lib/supabase/server'
import type { CoordinatorApi } from './api'
import { createMockApi } from './mock'
import { createFixtures } from './mock/fixtures'
import type { ModelData } from './model'
import { createRealApi } from './real'
import { readPage } from './real/page'

// Every function answers NOT_IMPLEMENTED, so /coordinator shows the dashboard that exists today.
const notImplemented = new Proxy({} as CoordinatorApi, {
  get: (_target, name) => name === 'then' ? undefined : async () => ({
    ok: false, error: { code: 'NOT_IMPLEMENTED', message: 'The coordinator dashboard is not available yet.' },
  }),
})

// Kept on globalThis so dev reloads do not reset the sample data.
const store = globalThis as typeof globalThis & { __coordinatorMock?: ModelData }

/**
 * COORDINATOR_API picks the backend:
 *   real  the database, as the signed-in user. Stays off until schema step 3 moves the old access rules onto access grants.
 *   mock  sample data. Never on the production site.
 *   unset nothing, so /coordinator keeps the dashboard that exists today.
 */
export function getCoordinatorApi(): CoordinatorApi {
  if (process.env.COORDINATOR_API === 'real') {
    return createRealApi({
      // The coordinator functions are not in the generated types (types/database.types.ts) yet.
      rpc: async (fn, args) => (await createClient()).rpc(fn as never, args as never),
      readPage: async (url) => readPage(await createClient(), url),
    })
  }
  if (process.env.COORDINATOR_API === 'mock' && process.env.VERCEL_ENV !== 'production') {
    store.__coordinatorMock ??= createFixtures()
    return createMockApi({ db: store.__coordinatorMock, userId: process.env.COORDINATOR_MOCK_USER || 'jordan' })
  }
  return notImplemented
}
