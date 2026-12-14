'use client'

import { useState } from 'react'
import type { Assignment, Book, BookRubric, Notice } from '@/lib/coordinator/types'
import { CoordinatorDecisionBar } from '@/components/ui/CoordinatorDecisionBar'
import { AssignmentStateBadge } from '@/components/ui/AssignmentStateBadge'
import { Banner } from '@/components/ui/Banner'
import { approveReview, returnReview } from '@/app/coordinator/contract-actions'
import { ReviewProgress } from '@/app/coordinator/components/ReviewProgress'
import { formatDate, pagesSummary } from '@/app/coordinator/components/coordinatorFormat'

export interface ReviewDecisionClientProps {
  book: Book
  rubric: BookRubric
  assignment: Assignment
  /** Whether the ratings and comments are shown below. False on sample data. */
  contentAvailable: boolean
}

/** The same assignment in the book a write returned, so the outcome is shown from the backend's answer. */
function sameAssignment(book: Book, assignmentId: string): { rubric: BookRubric; assignment: Assignment } | null {
  for (const rubric of book.rubrics) {
    const assignment = [...rubric.assignments, ...rubric.pastAssignments].find(a => a.assignmentId === assignmentId)
    if (assignment) return { rubric, assignment }
  }
  return null
}

/**
 * ST-11: the decision on one review, above the report. Release makes that one
 * review visible to the author; Return needs a note and sends it back to the
 * reviewer. The outcome comes from the book the contract returns, so no reload
 * is needed (a returned review has no `reviewId` any more and could not be
 * found again by this URL). A closed book is readable with no actions.
 */
export function ReviewDecisionClient({ book: initialBook, rubric: initialRubric, assignment: initialAssignment, contentAvailable }: ReviewDecisionClientProps) {
  const [decided, setDecided] = useState<{ book: Book; notices: Notice[] } | null>(null)

  const found = decided ? sameAssignment(decided.book, initialAssignment.assignmentId) : null
  const book = decided?.book ?? initialBook
  const rubric = found?.rubric ?? initialRubric
  const a = found?.assignment ?? initialAssignment
  const name = a.reviewer.name
  const closed = book.closedAt !== null
  // Always the review of the work on screen, never an id from the URL.
  const reviewId = a.reviewId

  const run = async (write: () => ReturnType<typeof approveReview>) => {
    const result = await write()
    if (!result.ok) throw new Error(result.error.message)
    setDecided({ book: result.data, notices: result.notices })
  }

  let decision: React.ReactNode
  if (a.state === 'submitted' && reviewId && !closed) {
    decision = (
      <CoordinatorDecisionBar
        approval="pending"
        reviewerName={name}
        onApprove={() => run(() => approveReview(reviewId))}
        onReturn={note => run(() => returnReview(reviewId, note))}
      />
    )
  } else if (a.state === 'released') {
    decision = <CoordinatorDecisionBar approval="approved" reviewerName={name} onApprove={async () => {}} onReturn={async () => {}} />
  } else if (a.state === 'returned') {
    decision = (
      <Banner tone={decided ? 'success' : 'info'} title={decided ? `Returned to ${name} with your note` : `Returned to ${name}`}>
        {name} can edit the review and submit it again. It comes back to Need Approval when they do.
      </Banner>
    )
  } else {
    decision = (
      <Banner tone="neutral">
        {name}’s work on this rubric was {a.state} on {formatDate(a.timeline.endedAt)}. There is nothing to decide.
      </Banner>
    )
  }

  return (
    <div className="flex flex-col gap-4" data-print-hide>
      <section className="rounded-lg border border-border bg-surface-card px-5 py-4">
        <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Screening one review</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h2 className="font-heading text-heading-sm text-text-primary leading-snug">{rubric.rubricTitle}</h2>
          <AssignmentStateBadge state={a.state} size="compact" />
        </div>
        <p className="mt-1 text-body-sm text-text-secondary">
          By {name} ({a.reviewer.email})
          {a.timeline.submittedAt && <> · Submitted {formatDate(a.timeline.submittedAt)}</>}
          {a.timeline.releasedAt && <> · Released {formatDate(a.timeline.releasedAt)}</>}
          {' · '}{pagesSummary(a.pages, book.pages.length)}
        </p>
        <ReviewProgress progress={a.progress} className="mt-3" />
        {!contentAvailable && (
          <p className="mt-3 text-body-sm text-text-muted">
            The ratings and comments appear here once the review service is connected. The numbers above come from the dashboard.
          </p>
        )}
      </section>

      {closed && (
        <Banner tone="neutral" title={`This cycle closed on ${formatDate(book.closedAt)}`}>
          The book is read only. Released reviews stay visible to the author.
        </Banner>
      )}

      {decision}

      {decided?.notices.map(n => <Banner key={n.code + n.message} tone="warning">{n.message}</Banner>)}
    </div>
  )
}

export default ReviewDecisionClient
