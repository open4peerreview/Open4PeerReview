import { redirect } from 'next/navigation'
import { getCoordinatorApi } from '@/lib/coordinator'
import { TABS, type CycleEvent, type Result, type Tab } from '@/lib/coordinator/types'
import { CoordinatorDashboardClient } from './CoordinatorDashboardClient'
import { LegacyCoordinatorDashboard } from './LegacyCoordinatorDashboard'
import { MembersSection } from './MembersSection'
import { MembersTables } from './MembersTables'

// Coordinator Dashboard R1, Part 1 (#39): the dashboard on the API contract.
// Data comes only from getCoordinatorApi(), called here on the server. This file
// must not call supabase.from() (tests/coordinator/contract-doc.test.ts).
//
// Until the real backend is connected, the contract answers NOT_IMPLEMENTED
// unless COORDINATOR_API=mock is set. In that case the dashboard that exists
// today is shown, so coordinators on the dev environment lose nothing.

interface CoordinatorDashboardProps {
  /** `?tab=` from the URL. */
  tab?: string
  /** `?book=` from the URL: the open card, whose history fills the right panel. */
  book?: string
  /** `?college=` from the URL: another college this person can manage. */
  college?: string
}

function isTab(value: string | undefined): value is Tab {
  return (TABS as readonly string[]).includes(value ?? '')
}

export async function CoordinatorDashboard({ tab, book, college }: CoordinatorDashboardProps) {
  const api = getCoordinatorApi()
  const dashboard = await api.getDashboard(college || undefined)

  if (!dashboard.ok) {
    if (dashboard.error.code === 'NOT_AUTHENTICATED') redirect('/login')
    if (dashboard.error.code === 'NOT_IMPLEMENTED') return <LegacyCoordinatorDashboard />
    return (
      <CoordinatorDashboardClient
        dashboard={null}
        notices={[]}
        error={dashboard.error}
        initialTab={isTab(tab) ? tab : 'need-assignment'}
        initialBookId={null}
        initialHistory={null}
        membersTable={<MembersSection />}
      />
    )
  }

  const openBook = book && dashboard.data.books.some(b => b.id === book) ? book : null
  const [initialHistory, homeWork] = await Promise.all([
    openBook ? api.getHistory(openBook) : Promise.resolve<Result<CycleEvent[]> | null>(null),
    // Part 8 (ST-16): this college's reviewers working for other colleges.
    api.listHomeReviewerWork(college || undefined),
  ])

  return (
    <CoordinatorDashboardClient
      dashboard={dashboard.data}
      notices={dashboard.notices}
      error={null}
      initialTab={isTab(tab) ? tab : 'need-assignment'}
      initialBookId={openBook}
      initialHistory={initialHistory}
      membersTable={
        <MembersTables
          institution={dashboard.data.institution}
          reviewers={dashboard.data.reviewers}
          rubrics={dashboard.data.rubrics}
          homeWork={homeWork}
          today={new Date().toISOString().slice(0, 10)}
          domains={<MembersSection sections={['domains']} />}
        />
      }
    />
  )
}
