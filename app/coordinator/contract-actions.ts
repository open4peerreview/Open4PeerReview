'use server'

// Server actions that call the coordinator API contract. Kept apart from
// actions.ts, which queries Supabase directly: a file that imports the contract
// must not call supabase.from() (tests/coordinator/contract-doc.test.ts).
// Each action returns the contract's Result so the component can show
// `error` and `notices`. Writes revalidate the dashboard route.

import { revalidatePath } from 'next/cache'
import { getCoordinatorApi } from '@/lib/coordinator'
import type { Book, CycleEvent, Id, Result, SubmissionChanges } from '@/lib/coordinator/types'

function refreshed<T>(result: Result<T>): Result<T> {
  if (result.ok) {
    revalidatePath('/coordinator')
    revalidatePath('/dev/coordinator-dashboard')
  }
  return result
}

/** Who did what on one book, newest first. Loaded when a card is opened. */
export async function loadHistory(documentId: Id): Promise<Result<CycleEvent[]>> {
  return getCoordinatorApi().getHistory(documentId)
}

/** Part 2 (ST-2): accept a new submission, once. */
export async function acceptSubmission(documentId: Id): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().acceptSubmission(documentId))
}

/** Part 2 (ST-2): change the details of a submission. Only the fields given are changed. */
export async function updateSubmission(documentId: Id, changes: SubmissionChanges): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().updateSubmission(documentId, changes))
}
