import { notFound } from 'next/navigation'
import { CoordinatorDashboard } from '@/app/coordinator/components/CoordinatorDashboard'

export const dynamic = 'force-dynamic'

type SearchParams = Record<string, string | string[] | undefined>

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

/**
 * The coordinator dashboard on the contract's sample data, without the sign-in
 * and role checks of /coordinator. Needs COORDINATOR_API=mock in .env.local;
 * COORDINATOR_MOCK_USER switches the person. Never available on the production site.
 */
export default async function CoordinatorDashboardPreviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (process.env.VERCEL_ENV === 'production') notFound()
  const params = await searchParams
  return (
    <CoordinatorDashboard
      tab={first(params.tab)}
      book={first(params.book)}
      college={first(params.college)}
    />
  )
}
