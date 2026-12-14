import Link, { useLinkStatus } from 'next/link'
import type { DistrictCollege, DistrictOverview, Institution, Result, Tab } from '@/lib/coordinator/types'
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable'
import { Banner } from '@/components/ui/Banner'

export interface DistrictCollegesProps {
  overview: Result<DistrictOverview>
  /** The dashboard of one college. */
  collegeHref: (college: Institution) => string
}

const COUNTS: { tab: Tab; header: string }[] = [
  { tab: 'need-assignment', header: 'Need assignment' },
  { tab: 'under-review', header: 'Under review' },
  { tab: 'need-approval', header: 'Need approval' },
  { tab: 'approved', header: 'Approved' },
  { tab: 'closed', header: 'Closed' },
]

function Count({ n }: { n: number }) {
  return <span className={n === 0 ? 'tabular-nums text-text-muted' : 'tabular-nums font-semibold'}>{n}</span>
}

/** Shown beside the college's name while its dashboard loads. */
function Opening() {
  const { pending } = useLinkStatus()
  return pending ? <span role="status" className="ml-2 font-normal text-text-muted">Opening…</span> : null
}

/**
 * ST-19: every college of the district with its books per tab, overdue work and
 * coordinators. The contract returns only this district's colleges.
 */
export function DistrictColleges({ overview, collegeHref }: DistrictCollegesProps) {
  if (!overview.ok) {
    return <Banner tone="error" title="The colleges could not be loaded">{overview.error.message}</Banner>
  }
  const columns: DataTableColumn<DistrictCollege>[] = [
    {
      id: 'college',
      header: 'College',
      cell: c => (
        <Link
          href={collegeHref(c.institution)}
          className="rounded-sm font-semibold text-primary underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {c.institution.name}
          <Opening />
        </Link>
      ),
    },
    ...COUNTS.map(({ tab, header }) => ({
      id: tab, header, align: 'right' as const, cell: (c: DistrictCollege) => <Count n={c.bookCounts[tab]} />,
    })),
    {
      id: 'overdue',
      header: 'Overdue reviews',
      align: 'right',
      cell: c => c.overdueCount > 0
        ? <span className="tabular-nums font-semibold text-error">{c.overdueCount}</span>
        : <Count n={0} />,
    },
    {
      id: 'coordinators',
      header: 'Coordinators',
      cell: c => c.coordinators.length > 0
        ? c.coordinators.map(g => g.person.name).join(', ')
        : <span className="font-semibold text-error">No coordinator</span>,
    },
  ]
  return (
    <DataTable
      caption={`Colleges of ${overview.data.district.name}`}
      rows={overview.data.colleges}
      rowKey={c => c.institution.id}
      columns={columns}
      empty="No colleges in this district yet."
    />
  )
}

export default DistrictColleges
