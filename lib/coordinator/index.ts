// Server side only. The one place pages and server actions get the coordinator API from.
import { createClient } from '@/lib/supabase/server'
import type { CoordinatorApi } from './api'
import { createMockApi } from './mock'
import { createFixtures } from './mock/fixtures'
import type { ModelData } from './model'
import { createRealApi } from './real'

// Kept on globalThis so dev reloads do not reset the sample data.
const store = globalThis as typeof globalThis & { __coordinatorMock?: ModelData }

/** The real backend, as the signed-in user. Sample data only when asked for, and never on the production site. */
export function getCoordinatorApi(): CoordinatorApi {
  if (process.env.COORDINATOR_API === 'mock' && process.env.VERCEL_ENV !== 'production') {
    store.__coordinatorMock ??= createFixtures()
    return createMockApi({ db: store.__coordinatorMock, userId: process.env.COORDINATOR_MOCK_USER || 'jordan' })
  }
  return createRealApi({
    // The coordinator functions are not in the generated types (types/database.types.ts) yet.
    rpc: async (fn, args) => (await createClient()).rpc(fn as never, args as never),
  })
}
