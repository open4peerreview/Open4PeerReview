import { notFound } from 'next/navigation'
import { ReviewerDashboard } from '@/app/reviewer/components/ReviewerDashboard'

export const dynamic = 'force-dynamic'

/**
 * The reviewer dashboard on the contract's sample data, without the sign-in.
 * Needs COORDINATOR_API=mock and COORDINATOR_MOCK_USER=ana (or ben) in
 * .env.local; book details and progress come from the review service, which
 * has no rows for sample books. Never available on the production site.
 */
export default async function ReviewerDashboardPreviewPage() {
  if (process.env.VERCEL_ENV === 'production') notFound()
  const user = process.env.COORDINATOR_MOCK_USER || 'jordan'
  return <ReviewerDashboard userId={user} displayName={user} />
}
