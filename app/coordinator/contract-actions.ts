'use server'

// Server actions that call the coordinator API contract. Kept apart from
// actions.ts, which queries Supabase directly: a file that imports the contract
// must not call supabase.from() (tests/coordinator/contract-doc.test.ts).
// Each action returns the contract's Result so the component can show
// `error` and `notices`.

import { getCoordinatorApi } from '@/lib/coordinator'
import type { CycleEvent, Id, Result } from '@/lib/coordinator/types'

/** Who did what on one book, newest first. Loaded when a card is opened. */
export async function loadHistory(documentId: Id): Promise<Result<CycleEvent[]>> {
  return getCoordinatorApi().getHistory(documentId)
}
