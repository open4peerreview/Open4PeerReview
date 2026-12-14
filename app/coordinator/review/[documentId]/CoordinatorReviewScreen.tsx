import { Suspense, type ComponentProps } from 'react'
import Link from 'next/link'
import type { Dashboard, Result } from '@/lib/coordinator/types'
import { ReportFeedbackView } from '@/app/author/feedback/[documentId]/ReportFeedbackView'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { ReviewDecisionClient, type ContentStatus } from './ReviewDecisionClient'
import { findReview } from './reviewAccess'

// Coordinator Dashboard R1, Part 5 (#39, ST-11): screen one review.
// The book, rubric and reviewer come from the contract (getDashboard, called by
// the page on the server). The review's ratings and comments are not part of
// the contract; the real page loads them from the review service and passes
// them in as `content`. On sample data there is no content and the decision
// still works; when loading fails, it does not (see ContentStatus).

type ReportProps = ComponentProps<typeof ReportFeedbackView>

/** What the report needs: the document and that one review. */
export type ReviewContent = Pick<ReportProps, 'document' | 'reviews' | 'allRubrics' | 'pdfUrl'>

export interface CoordinatorReviewScreenProps {
  dashboard: Result<Dashboard>
  documentId: string
  /** `?review=`: finds the work when there is no `?assignment=`. */
  reviewId: string | null
  /** `?assignment=`: the same work, findable after a return has taken the reviewId away. */
  assignmentId: string | null
  /** `?tab=`: the dashboard tab to go back to. */
  tab: string | null
  /** `?college=`: another college this person manages, kept on the way back. */
  college: string | null
  /** The dashboard this page was opened from: /coordinator or the dev preview. */
  dashboardPath: string
  content: ReviewContent | null
  contentStatus: ContentStatus
}

function Message({ title, children, backHref }: { title: string; children: React.ReactNode; backHref: string }) {
  return (
    <main className="flex-1 min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-2xl px-6 py-16">
        <Banner tone="neutral" title={title}>{children}</Banner>
        <Button variant="secondary" size="sm" className="mt-6" asChild>
          <Link href={backHref}>Back to the dashboard</Link>
        </Button>
      </div>
    </main>
  )
}

export function CoordinatorReviewScreen({ dashboard, documentId, reviewId, assignmentId, tab, college, dashboardPath, content, contentStatus }: CoordinatorReviewScreenProps) {
  const back = new URLSearchParams()
  back.set('tab', tab ?? 'need-approval')
  back.set('book', documentId)
  if (college) back.set('college', college)
  const backHref = `${dashboardPath}?${back}`

  if (!dashboard.ok) {
    return (
      <Message title="The review could not be opened" backHref={backHref}>{dashboard.error.message}</Message>
    )
  }
  if (!reviewId && !assignmentId) {
    return (
      <Message title="No review was chosen" backHref={backHref}>
        Open a book on the dashboard and use “Review report” on a submitted review.
      </Message>
    )
  }
  const found = findReview(dashboard.data.books, documentId, reviewId, assignmentId)
  if (!found) {
    return (
      <Message title="This review is not on your dashboard" backHref={backHref}>
        It may have been returned to the reviewer, or belong to a book another college manages.
      </Message>
    )
  }

  const { book, rubric, assignment } = found
  const report: ReviewContent = content ?? {
    document: {
      id: book.id,
      title: book.title,
      file_type: book.fileType,
      platform: book.platform,
      source_url: book.pages[0]?.url ?? null,
    },
    reviews: [],
    allRubrics: [],
    pdfUrl: null,
  }

  return (
    <main className="flex-1 min-h-0 flex flex-col">
      <Suspense fallback={null}>
        <ReportFeedbackView
          {...report}
          backHref={backHref}
          decisionSlot={
            <ReviewDecisionClient
              book={book}
              rubric={rubric}
              assignment={assignment}
              contentStatus={contentStatus}
            />
          }
        />
      </Suspense>
    </main>
  )
}

export default CoordinatorReviewScreen
