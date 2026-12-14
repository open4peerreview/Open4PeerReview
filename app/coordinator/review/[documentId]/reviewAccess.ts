import type { Assignment, Book, BookRubric } from '@/lib/coordinator/types'
import { formatDate } from '@/app/coordinator/components/coordinatorFormat'

// Which work the screening page (ST-11) shows, decided only from the books the
// contract returned, so a link can never reach a book this person does not manage.

export interface FoundReview { book: Book; rubric: BookRubric; assignment: Assignment }

/**
 * The work a link points at. The assignment id wins: it stays the same after a
 * return, while the review id in an old link may belong to something else.
 */
export function findReview(books: Book[], documentId: string, reviewId: string | null, assignmentId: string | null): FoundReview | null {
  const book = books.find(b => b.id === documentId)
  if (!book) return null
  const all = book.rubrics.flatMap(rubric =>
    [...rubric.assignments, ...rubric.pastAssignments].map(assignment => ({ book, rubric, assignment })))
  return (assignmentId !== null && all.find(f => f.assignment.assignmentId === assignmentId))
    || (reviewId !== null && all.find(f => f.assignment.reviewId === reviewId))
    || null
}

/**
 * The review whose ratings and comments may be read: only while it is submitted
 * or released. A draft, or a returned review being edited again, is never shown,
 * whatever the review service would answer.
 */
export function readableReviewId(a: Assignment): string | null {
  return a.state === 'submitted' || a.state === 'released' ? a.reviewId : null
}

/** Why there is no decision to make, for every state that has none. */
export function nothingToDecide(a: Assignment): string {
  const name = a.reviewer.name
  const on = a.timeline.endedAt ? ` on ${formatDate(a.timeline.endedAt)}` : ''
  switch (a.state) {
    case 'awaiting_acceptance': return `${name} has not answered the request to review yet.`
    case 'not_started': return `${name} accepted and has not started yet.`
    case 'in_progress': return `${name} is still working on this review. You can decide once it is submitted.`
    case 'declined': return `${name} declined this review${on}. There is nothing to decide.`
    case 'removed': return `${name} was taken off this rubric${on}. There is nothing to decide.`
    case 'cancelled': return `${name}’s work was cancelled${on}. There is nothing to decide.`
    default: return 'There is nothing to decide on this review.'
  }
}
