'use client'

import { useCallback, useMemo, useState, useTransition } from 'react'
import type { ReactNode } from 'react'
import Link from 'next/link'
import type { ApiError, Book, CycleEvent, Dashboard, Notice, Result, Tab } from '@/lib/coordinator/types'
import { DashboardShell } from '@/components/patterns/DashboardShell'
import { DashboardSidebar } from '@/components/patterns/DashboardSidebar'
import { TabBar } from '@/components/ui/TabBar'
import { StatCard } from '@/components/ui/StatCard'
import { EmptyState } from '@/components/ui/EmptyState'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { FilterPill } from '@/components/ui/FilterPill'
import { AttentionBadge, ATTENTION_ORDER } from '@/components/ui/AttentionBadge'
import { CoordinatorReviewCard } from './CoordinatorReviewCard'
import { RubricAssignments } from './RubricAssignments'
import { CycleHistoryPanel } from './CycleHistoryPanel'
import { formatDate } from './coordinatorFormat'
import { loadHistory } from '../contract-actions'

type SidebarItem = 'review-management' | 'members'

// The literal `id: '…'` entries are checked against the contract's TABS
// (tests/coordinator/contract-doc.test.ts).
const TAB_ITEMS: { id: Tab; label: string }[] = [
  { id: 'need-assignment', label: 'Need Assignment' },
  { id: 'under-review', label: 'Under Review' },
  { id: 'need-approval', label: 'Need Approval' },
  { id: 'approved', label: 'Approved' },
  { id: 'closed', label: 'Closed' },
]

const ERROR_TITLES: Record<ApiError['code'], string> = {
  NOT_AUTHENTICATED: 'Please sign in again',
  FORBIDDEN: 'No access',
  NOT_FOUND: 'Not found',
  CONFLICT: 'This no longer fits the current state',
  VALIDATION: 'Something is not right',
  NOT_IMPLEMENTED: 'The coordinator dashboard is not available yet',
}

interface HistoryState {
  events: CycleEvent[] | null
  loading: boolean
  error: string | null
}

interface CoordinatorDashboardClientProps {
  /** null when getDashboard failed; `error` says why. */
  dashboard: Dashboard | null
  notices: Notice[]
  error: ApiError | null
  initialTab: Tab
  initialBookId: string | null
  initialHistory: Result<CycleEvent[]> | null
  membersTable?: ReactNode
}

function TabCount({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-label-sm font-label font-semibold bg-[var(--color-surface-container-high)] text-text-secondary">
      {count}
    </span>
  )
}

function historyFromResult(result: Result<CycleEvent[]> | null): HistoryState {
  if (!result) return { events: null, loading: false, error: null }
  return result.ok
    ? { events: result.data, loading: false, error: null }
    : { events: null, loading: false, error: result.error.message }
}

/** Keeps `?tab=` and `?book=` in the address bar without a navigation. */
function syncUrl(tab: Tab, bookId: string | null) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('tab', tab)
  if (bookId) url.searchParams.set('book', bookId)
  else url.searchParams.delete('book')
  window.history.replaceState(window.history.state, '', url)
}

function matches(book: Book, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const haystack = [
    book.title,
    book.authors,
    book.author.name,
    ...book.rubrics.flatMap(r => [...r.assignments, ...r.pastAssignments].map(a => a.reviewer.name)),
  ]
  return haystack.some(s => s.toLowerCase().includes(q))
}

export function CoordinatorDashboardClient({
  dashboard,
  notices,
  error,
  initialTab,
  initialBookId,
  initialHistory,
  membersTable,
}: CoordinatorDashboardClientProps) {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab)
  const [activeSidebarItem, setActiveSidebarItem] = useState<SidebarItem>('review-management')
  const [search, setSearch] = useState('')
  const [needsMe, setNeedsMe] = useState(false)
  const [openBookId, setOpenBookId] = useState<string | null>(initialBookId)
  const [history, setHistory] = useState<HistoryState>(() => historyFromResult(initialHistory))
  const [, startTransition] = useTransition()

  const books = dashboard?.books ?? []
  const openBook = useMemo(() => books.find(b => b.id === openBookId) ?? null, [books, openBookId])

  const counts = useMemo(() => {
    const c = {} as Record<Tab, number>
    for (const t of TAB_ITEMS) c[t.id] = books.filter(b => b.tabs.includes(t.id)).length
    return c
  }, [books])

  const inTab = useMemo(() => books.filter(b => b.tabs.includes(activeTab)), [books, activeTab])
  const shown = useMemo(
    () => inTab.filter(b => (!needsMe || b.attention.length > 0) && matches(b, search)),
    [inTab, needsMe, search],
  )
  const filtered = needsMe || search.trim() !== ''

  const changeTab = (id: string) => {
    const tab = TAB_ITEMS.find(t => t.id === id)?.id ?? 'need-assignment'
    setActiveTab(tab)
    syncUrl(tab, openBookId)
  }

  const handleToggle = useCallback((book: Book, open: boolean) => {
    if (!open) {
      if (openBookId === book.id) {
        setOpenBookId(null)
        setHistory({ events: null, loading: false, error: null })
        syncUrl(activeTab, null)
      }
      return
    }
    setOpenBookId(book.id)
    setHistory({ events: null, loading: true, error: null })
    syncUrl(activeTab, book.id)
    startTransition(async () => {
      const result = await loadHistory(book.id)
      // Ignore a late answer for a card that is no longer the open one.
      setHistory(prev => (prev.loading ? historyFromResult(result) : prev))
    })
  }, [activeTab, openBookId])

  const sidebar = (
    <DashboardSidebar
      title="Coordinator Workspace"
      activeItem={activeSidebarItem}
      items={[
        { id: 'review-management', label: 'Review Management' },
        { id: 'members', label: 'Members' },
      ]}
      onNavigate={id => setActiveSidebarItem(id as SidebarItem)}
    />
  )

  const rightPanel = (
    <div className="p-4">
      <CycleHistoryPanel
        bookTitle={openBook?.title ?? null}
        events={history.events}
        loading={history.loading}
        error={history.error}
      />
    </div>
  )

  const header = (title: string, subtitle: ReactNode) => (
    <div className="mb-6">
      <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-secondary mb-2">
        Coordinator Workspace
      </p>
      <h1 className="text-heading-lg font-semibold font-heading text-text-primary">{title}</h1>
      <p className="text-body-md text-text-secondary mt-1">{subtitle}</p>
    </div>
  )

  return (
    <DashboardShell sidebar={sidebar} rightPanel={rightPanel}>
      <div className="px-8 py-8">

        {activeSidebarItem === 'review-management' && (
          <>
            {header(
              'Review Management',
              dashboard ? `Managing OER for ${dashboard.institution.name}` : 'Your college’s books could not be loaded.',
            )}

            {error && (
              <Banner
                tone="error"
                title={ERROR_TITLES[error.code]}
                className="mb-6"
                action={error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND' ? (
                  <Button size="sm" variant="secondary" asChild><Link href="/coordinator">Back to my college</Link></Button>
                ) : undefined}
              >
                {error.message}
              </Banner>
            )}

            {notices.map(n => (
              <Banner key={n.code + n.message} tone="warning" className="mb-4">{n.message}</Banner>
            ))}

            {dashboard && (
              <>
                {/* Stat cards: the four numbers match the first four tabs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
                  <StatCard value={counts['need-assignment']} label={`${counts['need-assignment'] === 1 ? 'Needs' : 'Need'} Assignment`} />
                  <StatCard value={counts['under-review']} label="Under Review" />
                  <StatCard value={counts['need-approval']} label={`${counts['need-approval'] === 1 ? 'Needs' : 'Need'} Approval`} />
                  <StatCard value={counts['approved']} label="Approved" />
                </div>

                <TabBar
                  tabs={TAB_ITEMS.map(t => ({ id: t.id, label: t.label, badge: <TabCount count={counts[t.id]} /> }))}
                  activeId={activeTab}
                  onChange={changeTab}
                  className="mb-4"
                />

                {/* Search and "Needs me" */}
                <div className="mb-6 flex flex-wrap items-center gap-3">
                  <div className="min-w-[16rem] flex-1">
                    <Input
                      type="search"
                      aria-label="Search books"
                      placeholder="Search by title, author or reviewer"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                    />
                  </div>
                  <FilterPill
                    label="Needs me"
                    count={inTab.filter(b => b.attention.length > 0).length}
                    selected={needsMe}
                    onClick={() => setNeedsMe(v => !v)}
                  />
                </div>

                {inTab.length === 0 ? (
                  <EmptyState message="Nothing here yet." sub={`No books are ${TAB_ITEMS.find(t => t.id === activeTab)?.label.toLowerCase()}.`} />
                ) : shown.length === 0 ? (
                  <div className="flex flex-col items-center gap-3">
                    <EmptyState message="Nothing matches." sub="Try another search, or show every book." />
                    {filtered && (
                      <Button size="sm" variant="secondary" onClick={() => { setSearch(''); setNeedsMe(false) }}>
                        Clear search and filter
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {shown.map(book => {
                      const closed = book.tabs.includes('closed')
                      return (
                        <div key={book.id}>
                          {book.attention.length > 0 && (
                            <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
                              {ATTENTION_ORDER.filter(r => book.attention.includes(r)).map(r => (
                                <AttentionBadge key={r} reason={r} />
                              ))}
                            </div>
                          )}
                          <CoordinatorReviewCard
                            {...book}
                            defaultOpen={book.id === openBookId}
                            onToggle={open => handleToggle(book, open)}
                            renderRubric={rubric => (
                              <RubricAssignments
                                rubric={rubric}
                                managingInstitution={dashboard.institution}
                                bookPages={book.pages}
                                // Part 1 reads only: Accept (Part 2), Assign (Part 3), follow-up
                                // and close (Part 4) and screening (Part 5) add the actions.
                                readOnly
                                canAssign={false}
                              />
                            )}
                            footer={closed && book.closedAt ? (
                              <p className="text-body-sm text-text-muted">
                                Closed {formatDate(book.closedAt)}. Readable, no further actions.
                              </p>
                            ) : undefined}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {activeSidebarItem === 'members' && (
          <>
            {header('Members', 'View everyone in your organization and their reviewer expertise.')}
            {membersTable}
          </>
        )}

      </div>
    </DashboardShell>
  )
}
