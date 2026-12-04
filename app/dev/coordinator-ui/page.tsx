import { notFound } from 'next/navigation'
import { getCoordinatorApi } from '@/lib/coordinator'
import { Banner } from '@/components/ui/Banner'
import { CoordinatorUiPreview } from './CoordinatorUiPreview'

export const dynamic = 'force-dynamic'

/**
 * Component gallery for the Coordinator Dashboard R1 UI, on the contract's sample data.
 * Needs COORDINATOR_API=mock in .env.local. Never available on the production site.
 */
export default async function CoordinatorUiPreviewPage() {
  if (process.env.VERCEL_ENV === 'production') notFound()

  const api = getCoordinatorApi()
  const dashboard = await api.getDashboard()
  if (!dashboard.ok) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <Banner tone="error" title="Sample data is not available">
          {dashboard.error.message} Add <code>COORDINATOR_API=mock</code> to <code>.env.local</code> and restart the dev server.
        </Banner>
      </main>
    )
  }

  const books = dashboard.data.books
  const active = books.find(b => b.id === 'doc-active') ?? books[0]
  const rubric = active?.rubrics[0]
  const [history, candidates, homeWork] = await Promise.all([
    active ? api.getHistory(active.id) : null,
    active && rubric ? api.searchReviewers({ documentId: active.id, rubricId: rubric.rubricId }) : null,
    api.listHomeReviewerWork(),
  ])

  return (
    <CoordinatorUiPreview
      dashboard={dashboard.data}
      history={history?.ok ? history.data : []}
      candidates={candidates?.ok ? candidates.data : []}
      homeWork={homeWork.ok ? homeWork.data : []}
    />
  )
}
