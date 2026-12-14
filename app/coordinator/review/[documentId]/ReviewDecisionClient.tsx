'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Assignment, Book, BookRubric, Notice } from '@/lib/coordinator/types'
import { CoordinatorDecisionBar } from '@/components/ui/CoordinatorDecisionBar'
import { AssignmentStateBadge } from '@/components/ui/AssignmentStateBadge'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { approveReview, returnReview } from '@/app/coordinator/contract-actions'
import { ReviewProgress } from '@/app/coordinator/components/ReviewProgress'
import { formatDate, pagesSummary } from '@/app/coordinator/components/coordinatorFormat'

/**
 * Whether the ratings and comments are shown below.
 * - ready: they are.
 * - failed: they should be, but did not load. No decision until they do.
 * - withheld: the review is not submitted or released, so it may not be read.
 * - sample: the dev preview, which has no stored reviews; deciding still works.
 */
export type ContentStatus = 'ready' | 'failed' | 'withheld' | 'sample'

export interface ReviewDecisionClientProps {
  book: Book
  rubric: BookRubric
  assignment: Assignment
  contentStatus: ContentStatus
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
export function ReviewDecisionClient({ book: initialBook, rubric: initialRubric, assignment: initialAssignment, contentStatus }: ReviewDecisionClientProps) {
  const router = useRouter()
  const [retrying, startRetry] = useTransition()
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

  const undecided = a.state === 'submitted' && reviewId !== null && !closed

  let decision: React.ReactNode
  if (undecided && contentStatus === 'failed') {
    // Nobody releases a review they could not read; the banner below says so.
    decision = null
  } else if (undecided) {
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
        {contentStatus === 'sample' && (
          <p className="mt-3 text-body-sm text-text-muted">
            Sample data has no ratings or comments to show. The numbers above come from the dashboard.
          </p>
        )}
      </section>

      {closed && (
        <Banner tone="neutral" title={`This cycle closed on ${formatDate(book.closedAt)}`}>
          The book is read only. Released reviews stay visible to the author.
        </Banner>
      )}

      {contentStatus === 'failed' && (
        <Banner
          tone="error"
          title="The ratings and comments could not be loaded"
          action={<Button size="sm" variant="secondary" loading={retrying} onClick={() => startRetry(() => router.refresh())}>Try again</Button>}
        >
          {undecided ? 'You can release the review or send it back once you can read it here.' : 'The decision below is not affected.'}
        </Banner>
      )}

      {decision}

      {decided?.notices.map(n => <Banner key={n.code + n.message} tone="warning">{n.message}</Banner>)}
    </div>
  )
}

export default ReviewDecisionClient
