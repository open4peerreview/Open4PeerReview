'use server'

// Server actions that call the coordinator API contract. Kept apart from
// actions.ts, which queries Supabase directly: a file that imports the contract
// must not call supabase.from() (tests/coordinator/contract-doc.test.ts).
// Each action returns the contract's Result so the component can show
// `error` and `notices`. Writes revalidate the dashboard route.

import { revalidatePath } from 'next/cache'
import { getCoordinatorApi } from '@/lib/coordinator'
import type {
  AssignInput, Book, ContactLog, CycleEvent, Id, Result, ReviewerCandidate, ReviewerQuery, SubmissionChanges,
} from '@/lib/coordinator/types'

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

/** Part 3 (ST-4): candidates for one rubric of one book, own college first. */
export async function searchReviewers(query: ReviewerQuery): Promise<Result<ReviewerCandidate[]>> {
  return getCoordinatorApi().searchReviewers(query)
}

/** Part 3 (ST-3, ST-6, ST-17): add one reviewer to one rubric. */
export async function assignReviewer(input: AssignInput): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().assignReviewer(input))
}

/** Part 3 (ST-6): take a reviewer off before they start. */
export async function removeReviewer(assignmentId: Id): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().removeReviewer(assignmentId))
}

/** Parts 3, 4, 6 (ST-5, ST-10, ST-1): record that an email draft was shown. Once per draft. */
export async function logContact(input: ContactLog): Promise<Result<null>> {
  return refreshed(await getCoordinatorApi().logContact(input))
}
