'use server'

// Server actions that call the coordinator API contract. Kept apart from
// actions.ts, which queries Supabase directly: a file that imports the contract
// must not call supabase.from() (tests/coordinator/contract-doc.test.ts).
// Each action returns the contract's Result so the component can show
// `error` and `notices`. Writes revalidate the dashboard route.

import { revalidatePath } from 'next/cache'
import { getCoordinatorApi } from '@/lib/coordinator'
import type {
  AssignInput, Book, ContactLog, CycleEvent, DistrictOverview, GrantInput, Id, InstitutionReviewer, IsoDay, MyAssignment,
  RegisterInput, Result, ReviewerCandidate, ReviewerQuery, SubmissionChanges, TrainingInput,
} from '@/lib/coordinator/types'

function refreshed<T>(result: Result<T>): Result<T> {
  if (result.ok) {
    revalidatePath('/coordinator')
    revalidatePath('/dev/coordinator-dashboard')
    revalidatePath('/coordinator/review/[documentId]', 'page')
    revalidatePath('/reviewer')
    revalidatePath('/dev/reviewer-dashboard')
  }
  return result
}

/** Who did what on one book, newest first. Loaded when a card is opened. */
export async function loadHistory(documentId: Id): Promise<Result<CycleEvent[]>> {
  return getCoordinatorApi().getHistory(documentId)
}

/**
 * Part 6 (ST-1): right after SubmissionModal saved a book for someone else,
 * name the author and the college. Also corrects the author's email while
 * they have not joined.
 */
export async function registerSubmission(documentId: Id, input: RegisterInput): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().registerSubmission(documentId, input))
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

/** Part 4 (ST-10): a new due date, today or later, or null for none. Not on finished work. */
export async function setDueDate(assignmentId: Id, dueAt: IsoDay | null): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().setDueDate(assignmentId, dueAt))
}

/** Part 4 (ST-10): hand unfinished work to someone else. Same rubric, pages and due date. */
export async function reassignReviewer(
  assignmentId: Id,
  input: Pick<AssignInput, 'reviewer' | 'compensation'>,
): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().reassign(assignmentId, input))
}

/**
 * Part 4 (ST-12): close the cycle. With unfinished work the contract answers
 * CONFLICT and `error.openWork`; the caller confirms and calls again with
 * `cancelOpenWork: true`.
 */
export async function closeCycle(documentId: Id, options?: { cancelOpenWork: boolean }): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().closeCycle(documentId, options))
}

/** Part 5 (ST-11): release one submitted review to the author. */
export async function approveReview(reviewId: Id): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().approveReview(reviewId))
}

/** Part 5 (ST-11): send one submitted review back to its reviewer. The note is required. */
export async function returnReview(reviewId: Id, note: string): Promise<Result<Book>> {
  return refreshed(await getCoordinatorApi().returnReview(reviewId, note))
}

/** Parts 3, 4, 6 (ST-5, ST-10, ST-1): record that an email draft was shown. Once per draft. */
export async function logContact(input: ContactLog): Promise<Result<null>> {
  return refreshed(await getCoordinatorApi().logContact(input))
}

// ── Members (Part 8, #42, ST-16, ST-18) ──────────────────────────────────

/** A training date, today or earlier, or null to clear it. Display only; never blocks an assignment. */
export async function recordTraining(input: TrainingInput): Promise<Result<InstitutionReviewer>> {
  return refreshed(await getCoordinatorApi().recordTraining(input))
}

// ── District (Part 9, #43, ST-21) ─────────────────────────────────────────

/** Give someone with an account access to one college, or to the whole district. */
export async function grantAccess(input: GrantInput): Promise<Result<DistrictOverview>> {
  return refreshed(await getCoordinatorApi().grantAccess(input))
}

/** End one access at once. Not your own, and not the last district account. */
export async function revokeAccess(grantId: Id): Promise<Result<DistrictOverview>> {
  return refreshed(await getCoordinatorApi().revokeAccess(grantId))
}

// ── Reviewer (Part 7, #41, ST-7) ─────────────────────────────────────────

/** Accept every waiting rubric of one book. Returns the reviewer's current work. */
export async function acceptMyDocument(documentId: Id): Promise<Result<MyAssignment[]>> {
  return refreshed(await getCoordinatorApi().acceptDocument(documentId))
}

/** Decline every waiting rubric of one book. The note is the reason, and is required. */
export async function declineMyDocument(documentId: Id, note: string): Promise<Result<null>> {
  return refreshed(await getCoordinatorApi().declineDocument(documentId, note))
}
