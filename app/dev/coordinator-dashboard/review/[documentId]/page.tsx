import { notFound } from 'next/navigation'
import { getCoordinatorApi } from '@/lib/coordinator'
import { CoordinatorReviewScreen } from '@/app/coordinator/review/[documentId]/CoordinatorReviewScreen'

export const dynamic = 'force-dynamic'

type SearchParams = Record<string, string | string[] | undefined>

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

/**
 * Part 5's review screening page on the contract's sample data, without the
 * sign-in. Sample books have no stored review, so the report below the decision
 * stays empty; the decision itself works. Needs COORDINATOR_API=mock in
 * .env.local. Never available on the production site.
 */
export default async function CoordinatorReviewPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ documentId: string }>
  searchParams: Promise<SearchParams>
}) {
  if (process.env.VERCEL_ENV === 'production') notFound()
  const { documentId } = await params
  const query = await searchParams
  const college = first(query.college) ?? null
  const dashboard = await getCoordinatorApi().getDashboard(college || undefined)
  return (
    <CoordinatorReviewScreen
      dashboard={dashboard}
      documentId={documentId}
      reviewId={first(query.review) ?? null}
      assignmentId={first(query.assignment) ?? null}
      tab={first(query.tab) ?? null}
      college={college}
      dashboardPath="/dev/coordinator-dashboard"
      content={null}
      contentStatus="sample"
    />
  )
}
