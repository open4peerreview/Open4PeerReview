import { redirect, notFound } from 'next/navigation'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getDocumentFeedback, getSignedUrl } from '@/lib/supabase/queries'
import { getCoordinatorApi } from '@/lib/coordinator'
import { ReportFeedbackView } from '@/app/author/feedback/[documentId]/ReportFeedbackView'
import { CoordinatorDecisionClient } from './CoordinatorDecisionClient'
import { CoordinatorReviewScreen, type ReviewContent } from './CoordinatorReviewScreen'
import { findReview, readableReviewId } from './reviewAccess'

// Coordinator Dashboard R1, Part 5 (#39, ST-11): screen one review.
// The book and the reviewer come from getCoordinatorApi(), called here on the
// server; this file must not call supabase.from() (tests/coordinator). The
// review's ratings and comments still come from the review service through
// getDocumentFeedback, since the contract never carries review content.
//
// Until the real backend is connected (#48) the contract answers
// NOT_IMPLEMENTED; the page that exists today is then shown unchanged.

type SearchParams = Record<string, string | string[] | undefined>

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

type Supabase = Awaited<ReturnType<typeof createClient>>

/** That one review, with the document, or null when the review service has nothing for it. */
async function loadContent(supabase: Supabase, documentId: string, reviewId: string): Promise<ReviewContent | null> {
  try {
    const data = await getDocumentFeedback(supabase, documentId)
    if (!data.isCoordinator) return null
    const isHtml = data.document.file_type === 'html'
    const pdfUrl = isHtml || !data.document.storage_path ? null : await getSignedUrl(supabase, data.document.storage_path)
    return {
      document: data.document,
      reviews: data.reviews.filter(r => r.id === reviewId),
      allRubrics: data.allRubrics,
      pdfUrl,
    }
  } catch {
    return null
  }
}

/** The page before the contract: the first submitted review, decided through actions.ts. */
async function LegacyCoordinatorReviewPage({ supabase, documentId }: { supabase: Supabase; documentId: string }) {
  try {
    const data = await getDocumentFeedback(supabase, documentId)
    if (!data.isCoordinator) redirect('/coordinator')

    const isHtml = data.document.file_type === 'html'
    const pdfUrl = isHtml || !data.document.storage_path
      ? null
      : await getSignedUrl(supabase, data.document.storage_path)

    const firstReview = data.reviews[0] ?? null
    const reviewerName = firstReview?.reviewer?.display_name ?? firstReview?.reviewer?.email ?? 'Anonymous Reviewer'

    return (
      <main className="flex-1 min-h-0 flex flex-col">
        <Suspense fallback={null}>
          <ReportFeedbackView
            document={data.document}
            reviews={data.reviews}
            allRubrics={data.allRubrics}
            pdfUrl={pdfUrl}
            decisionSlot={
              firstReview ? (
                <CoordinatorDecisionClient
                  reviewId={firstReview.id}
                  approval={(firstReview.coordinator_approval ?? null) as 'pending' | 'approved' | 'changes_requested' | null}
                  reviewerName={reviewerName}
                />
              ) : undefined
            }
          />
        </Suspense>
      </main>
    )
  } catch {
    notFound()
  }
}

export default async function CoordinatorReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ documentId: string }>
  searchParams: Promise<SearchParams>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { documentId } = await params
  const query = await searchParams
  const college = first(query.college) ?? null

  const dashboard = await getCoordinatorApi().getDashboard(college || undefined)
  if (!dashboard.ok && dashboard.error.code === 'NOT_AUTHENTICATED') redirect('/login')
  if (!dashboard.ok && dashboard.error.code === 'NOT_IMPLEMENTED') {
    return <LegacyCoordinatorReviewPage supabase={supabase} documentId={documentId} />
  }

  const reviewId = first(query.review) ?? null
  const assignmentId = first(query.assignment) ?? null
  const found = dashboard.ok ? findReview(dashboard.data.books, documentId, reviewId, assignmentId) : null
  const readable = found ? readableReviewId(found.assignment) : null
  return (
    <CoordinatorReviewScreen
      dashboard={dashboard}
      documentId={documentId}
      reviewId={reviewId}
      assignmentId={assignmentId}
      tab={first(query.tab) ?? null}
      college={college}
      dashboardPath="/coordinator"
      content={readable ? await loadContent(supabase, documentId, readable) : null}
    />
  )
}
