'use client'

import { useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { acceptDocument, declineDocument } from '@/app/coordinator/actions'
import { acceptMyDocument, declineMyDocument } from '@/app/coordinator/contract-actions'
import type { ApiError, Notice, Result } from '@/lib/coordinator/types'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Banner } from '@/components/ui/Banner'

type SortOrder = 'az' | 'recent' | 'oldest'
type Tab = 'my-reviews' | 'active-public' | 'active-private' | 'completed' | 'completed-public' | 'completed-private' | 'task-pool'
import { DashboardShell } from '@/components/patterns/DashboardShell'
import { DashboardSidebar } from '@/components/patterns/DashboardSidebar'
import { FilterPillGroup } from '@/components/patterns/FilterPillGroup'
import { ReviewerCard } from '@/components/patterns/ReviewerCard'
import type { ReviewerCardProps } from '@/components/patterns/ReviewerCard'
import { CompletedReviewCard } from '@/components/patterns/CompletedReviewCard'
import type { CompletedReviewCardProps } from '@/components/patterns/CompletedReviewCard'
import { TaskPoolCard } from '@/components/patterns/TaskPoolCard'
import type { TaskPoolCardProps } from '@/components/patterns/TaskPoolCard'
import { ActivityFeedPlaceholder } from '@/components/patterns/ActivityFeedPlaceholder'
import { EmptyState } from '@/components/ui/EmptyState'

interface Props {
  displayName: string
  activeCards: Omit<ReviewerCardProps, 'onNavigate'>[]
  completedCards: CompletedReviewCardProps[]
  taskCards: Omit<TaskPoolCardProps, 'onAccept' | 'onDecline' | 'pending'>[]
  /**
   * Part 7 (#41): where the cards came from. On the contract, Accept and Decline
   * go through it too and its notices and errors are shown. Default: as before.
   */
  source?: 'legacy' | 'contract'
  notices?: Notice[]
  error?: ApiError | null
  /** The assignments are right, but titles, authors and progress did not load. */
  detailsFailed?: boolean
}

/** ST-7: the one line that tells reviewers what coordinators can and cannot see. */
const PROGRESS_NOTE = 'Coordinators can see how far along each review is (criteria rated, comments, annotations), never what you wrote.'

export function ReviewerDashboardClient({
  displayName: _displayName, activeCards, completedCards, taskCards, source = 'legacy', notices = [], error = null, detailsFailed = false,
}: Props) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const initialTab = (searchParams.get('tab') ?? 'my-reviews') as Tab
  const [activeTab, setActiveTab] = useState<Tab>(initialTab)
  const [confirmModal, setConfirmModal] = useState<'accepted' | 'declined' | null>(null)
  const [acceptConfirm, setAcceptConfirm] = useState<{ id: string; publicReview: boolean } | null>(null)
  const [sortBy, setSortBy] = useState<SortOrder>('az')
  const [showSubmittedModal, setShowSubmittedModal] = useState(searchParams.get('submitted') === 'true')
  // Part 7: which book an accept or decline is running for, and what the contract answered.
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ error: ApiError | null; notices: Notice[] }>({ error: null, notices: [] })

  /** Runs one answer through the contract. A lost connection is shown too, and never leaves the buttons disabled. */
  const answer = async (id: string, write: () => Promise<Result<unknown>>) => {
    setPendingId(id)
    try {
      const result = await write()
      setFeedback(result.ok ? { error: null, notices: result.notices } : { error: result.error, notices: [] })
      return result.ok
    } catch {
      setFeedback({ error: { code: 'CONFLICT', message: 'Your answer may not have been saved.' }, notices: [] })
      return false
    } finally {
      setPendingId(null)
    }
  }

  const accept = async (id: string) => {
    if (source !== 'contract') {
      await acceptDocument(id)
      return true
    }
    return answer(id, () => acceptMyDocument(id))
  }

  const decline = async (id: string, note: string) => {
    if (source !== 'contract') {
      await declineDocument(id, note)
      return true
    }
    return answer(id, () => declineMyDocument(id, note))
  }

  // Clear ?submitted from the URL so a refresh doesn't re-show the modal
  useEffect(() => {
    if (searchParams.get('submitted') === 'true') {
      router.replace('/reviewer?tab=completed', { scroll: false })
    }
  }, [])

  // My Reviews filters
  const [activeFilter, setActiveFilter] = useState('all')

  // Completed tab filters
  const [completedFilter, setCompletedFilter] = useState('all')

  // Task Pool filters
  const [poolRubricFilter, setPoolRubricFilter] = useState('all')

  const handleTabChange = (id: string) => {
    setActiveTab(id as Tab)
    setActiveFilter('all')
    setCompletedFilter('all')
    setPoolRubricFilter('all')
  }

  // ── My Reviews ──────────────────────────────────────────────────────────────

  const getCardStatus = (card: typeof activeCards[number]) =>
    card.rubrics.some(r => r.ratedCount > 0 || r.started) ? 'in-progress' : 'not-started'

  const baseActiveCards =
    activeTab === 'active-public'  ? activeCards.filter(c => c.publicReview === true) :
    activeTab === 'active-private' ? activeCards.filter(c => c.publicReview === false) :
    activeCards

  const filterOptions = [
    { value: 'all',         label: 'All',         count: baseActiveCards.length },
    { value: 'in-progress', label: 'In Progress', count: baseActiveCards.filter(c => getCardStatus(c) === 'in-progress').length },
    { value: 'not-started', label: 'Not Started', count: baseActiveCards.filter(c => getCardStatus(c) === 'not-started').length },
  ]

  const filteredActiveCards = activeFilter === 'all'
    ? baseActiveCards
    : baseActiveCards.filter(c => getCardStatus(c) === activeFilter)

  // ── Completed ───────────────────────────────────────────────────────────────

  const baseCompletedCards =
    activeTab === 'completed-public'  ? completedCards.filter(c => c.publicReview === true) :
    activeTab === 'completed-private' ? completedCards.filter(c => c.publicReview === false) :
    completedCards

  const completedRubrics = ['all', ...Array.from(new Set(baseCompletedCards.flatMap(c => c.rubrics.map(r => r.rubricTitle))))]

  const completedFilterOptions = completedRubrics.map(rubric => ({
    value: rubric,
    label: rubric === 'all' ? 'All' : rubric,
    count: rubric === 'all'
      ? baseCompletedCards.length
      : baseCompletedCards.filter(c => c.rubrics.some(r => r.rubricTitle === rubric)).length,
  }))

  const filteredCompletedCards = completedFilter === 'all'
    ? baseCompletedCards
    : baseCompletedCards.filter(c => c.rubrics.some(r => r.rubricTitle === completedFilter))

  // ── Task Pool ────────────────────────────────────────────────────────────────

  const poolRubrics = ['all', ...Array.from(new Set(taskCards.flatMap(c => c.rubrics.map(r => r.rubricTitle))))]

  const filteredTaskCards = taskCards
    .filter(c => poolRubricFilter === 'all' || c.rubrics.some(r => r.rubricTitle === poolRubricFilter))

  const poolRubricOptions = poolRubrics.map(rubric => ({
    value: rubric,
    label: rubric === 'all' ? 'All' : rubric,
    count: rubric === 'all'
      ? taskCards.length
      : taskCards.filter(c => c.rubrics.some(r => r.rubricTitle === rubric)).length,
  }))

  // ── Sidebar / layout ─────────────────────────────────────────────────────────

  const sidebarItems = [
    { id: 'my-reviews',        label: 'Active Reviews', count: activeCards.length },
    { id: 'active-public',     label: 'Public',  count: activeCards.filter(c => c.publicReview === true).length,   indent: true },
    { id: 'active-private',    label: 'Private', count: activeCards.filter(c => c.publicReview === false).length,  indent: true },
    { id: 'completed',         label: 'Completed',      count: completedCards.length },
    { id: 'completed-public',  label: 'Public',  count: completedCards.filter(c => c.publicReview === true).length,  indent: true },
    { id: 'completed-private', label: 'Private', count: completedCards.filter(c => c.publicReview === false).length, indent: true },
    { id: 'task-pool',         label: 'Task Pool',      count: taskCards.length },
  ]

  const sidebar = (
    <DashboardSidebar
      activeItem={activeTab}
      items={sidebarItems}
      onNavigate={handleTabChange}
    />
  )

  const rightPanel = (
    <div className="p-4">
      <ActivityFeedPlaceholder />
    </div>
  )

  const headingMap: Record<Tab, { heading: string; description: string }> = {
    'my-reviews':        { heading: 'Active Reviews',            description: source === 'contract' ? `Manage your active review assignments. ${PROGRESS_NOTE}` : 'Manage your active review assignments.' },
    'active-public':     { heading: 'Active Public Reviews',     description: 'Public reviews currently in progress.' },
    'active-private':    { heading: 'Active Private Reviews',    description: 'Private reviews currently in progress.' },
    'completed':         { heading: 'Completed Reviews',         description: 'Reviews you have submitted.' },
    'completed-public':  { heading: 'Completed Public Reviews',  description: 'Public reviews you have submitted.' },
    'completed-private': { heading: 'Completed Private Reviews', description: 'Private reviews you have submitted.' },
    'task-pool':         { heading: 'Task Pool',                 description: 'OERs available for you to review.' },
  }

  const { heading, description } = headingMap[activeTab]

  return (
    <DashboardShell sidebar={sidebar} rightPanel={rightPanel}>
      <div className="px-8 py-8">

        {/* Page header */}
        <div className="mb-6">
          <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-secondary mb-2">
            Reviewer Workspace
          </p>
          <h1 className="text-heading-lg font-semibold font-heading text-text-primary">
            {heading}
          </h1>
          <p className="text-body-md text-text-secondary mt-1">
            {description}
          </p>
        </div>

        {/* Part 7: what the contract answered */}
        {error && (
          <Banner tone="error" className="mb-6" title="Your assignments could not be loaded">{error.message}</Banner>
        )}
        {detailsFailed && (
          <Banner tone="warning" className="mb-4" title="Book details and progress could not be loaded">
            Your assignments below are right and your work is safe. Reload the page to see titles, authors and progress.
          </Banner>
        )}
        {notices.map(n => <Banner key={n.code + n.message} tone="warning" className="mb-4">{n.message}</Banner>)}
        {feedback.error && (
          <Banner tone="error" className="mb-4" onDismiss={() => setFeedback(f => ({ ...f, error: null }))}>
            {feedback.error.message}{feedback.error.code === 'CONFLICT' && ' Reload to see the current state.'}
          </Banner>
        )}
        {feedback.notices.map(n => (
          <Banner key={n.code + n.message} tone="warning" className="mb-4" onDismiss={() => setFeedback(f => ({ ...f, notices: [] }))}>{n.message}</Banner>
        ))}

        {/* Active Reviews tab */}
        {(['my-reviews', 'active-public', 'active-private'] as Tab[]).includes(activeTab) && (() => {
          const sortedCards = [...filteredActiveCards].sort((a, b) => {
            if (sortBy === 'az') return a.title.localeCompare(b.title)
            const da = new Date(a.claimedAt).getTime()
            const db = new Date(b.claimedAt).getTime()
            return sortBy === 'recent' ? db - da : da - db
          })
          return (
            <>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-sans font-medium text-xs text-text-secondary whitespace-nowrap">Sort:</span>
                  <div className="w-44">
                    <Select size="compact" value={sortBy} onChange={e => setSortBy(e.target.value as SortOrder)}>
                      <option value="az">A–Z</option>
                      <option value="recent">Most Recent First</option>
                      <option value="oldest">Oldest First</option>
                    </Select>
                  </div>
                </div>
                <FilterPillGroup options={filterOptions} value={activeFilter} onChange={setActiveFilter} size="sm" />
              </div>
              <div className="mt-6 space-y-4">
                {sortedCards.length === 0 ? (
                  <EmptyState message="No active reviews." sub="Check the Task Pool to find new assignments." />
                ) : (
                  sortedCards.map(card => <ReviewerCard key={card.id} {...card} />)
                )}
              </div>
            </>
          )
        })()}

        {/* Completed tab */}
        {(['completed', 'completed-public', 'completed-private'] as Tab[]).includes(activeTab) && (() => {
          const sortedCards = [...filteredCompletedCards].sort((a, b) => {
            if (sortBy === 'az') return a.title.localeCompare(b.title)
            const da = new Date(a.completedAt).getTime()
            const db = new Date(b.completedAt).getTime()
            return sortBy === 'recent' ? db - da : da - db
          })
          return (
            <>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-sans font-medium text-xs text-text-secondary whitespace-nowrap">Sort:</span>
                  <div className="w-44">
                    <Select size="compact" value={sortBy} onChange={e => setSortBy(e.target.value as SortOrder)}>
                      <option value="az">A–Z</option>
                      <option value="recent">Most Recent First</option>
                      <option value="oldest">Oldest First</option>
                    </Select>
                  </div>
                </div>
                {baseCompletedCards.length > 0 && (
                  <FilterPillGroup options={completedFilterOptions} value={completedFilter} onChange={setCompletedFilter} size="sm" />
                )}
              </div>
              <div className="mt-6 space-y-4">
                {baseCompletedCards.length === 0 ? (
                  <EmptyState message="No completed reviews yet." sub="Completed reviews will appear here once submitted." />
                ) : (
                  sortedCards.map(card => <CompletedReviewCard key={card.id} {...card} />)
                )}
              </div>
            </>
          )
        })()}

        {/* Task Pool tab */}
        {activeTab === 'task-pool' && (() => {
          const sortedCards = [...filteredTaskCards].sort((a, b) => {
            if (sortBy === 'az') return a.title.localeCompare(b.title)
            const da = new Date(a.submittedAt).getTime()
            const db = new Date(b.submittedAt).getTime()
            return sortBy === 'recent' ? db - da : da - db
          })
          return (
            <>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-sans font-medium text-xs text-text-secondary whitespace-nowrap">Sort:</span>
                  <div className="w-44">
                    <Select size="compact" value={sortBy} onChange={e => setSortBy(e.target.value as SortOrder)}>
                      <option value="az">A–Z</option>
                      <option value="recent">Most Recent First</option>
                      <option value="oldest">Oldest First</option>
                    </Select>
                  </div>
                </div>
                {taskCards.length > 0 && (
                  <FilterPillGroup options={poolRubricOptions} value={poolRubricFilter} onChange={setPoolRubricFilter} size="sm" />
                )}
              </div>
              <div className="mt-6 space-y-4">
                {taskCards.length === 0 ? (
                  <EmptyState message="No tasks available." sub="Check back later for new assignments." />
                ) : sortedCards.length === 0 ? (
                  <EmptyState message="No tasks match the selected filters." sub="Try adjusting the filters above." />
                ) : (
                  sortedCards.map(card => (
                    <TaskPoolCard
                      key={card.id}
                      {...card}
                      pending={pendingId === card.id}
                      onAccept={() => {
                        setAcceptConfirm({ id: card.id, publicReview: card.publicReview ?? false })
                      }}
                      onDecline={async (id, declineNote) => {
                        if (!(await decline(id, declineNote))) return
                        router.refresh()
                        setConfirmModal('declined')
                      }}
                    />
                  ))
                )}
              </div>
            </>
          )
        })()}

      </div>
      {/* Accept confirmation modal */}
      <Modal open={acceptConfirm !== null} onClose={() => setAcceptConfirm(null)}>
        <div
          onClick={e => e.stopPropagation()}
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-surface-card rounded-lg shadow-4 p-6"
        >
          <button
            type="button"
            onClick={() => setAcceptConfirm(null)}
            aria-label="Close"
            className="absolute top-4 right-4 text-text-muted hover:text-text-primary transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 4L4 12M4 4l8 8" />
            </svg>
          </button>
          <h2 className="font-heading text-title-md text-text-primary mb-3 pr-6">Accept this review?</h2>
          <p className="text-body-md text-text-secondary mb-6">
            {acceptConfirm?.publicReview
              ? 'This is a public review. If the author chooses to publish it, your feedback, ratings, and comments may appear on the O4PR public site alongside the OER. Once accepted, this task moves to your active reviews.'
              : 'This is a private review. Your feedback, ratings, and comments will only be visible to the author and coordinators, and won\'t appear on the public site. Once accepted, this task moves to your active reviews.'}
          </p>
          <div className="flex items-center justify-end gap-3">
            <Button variant="secondary" size="md" onClick={() => setAcceptConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              loading={acceptConfirm !== null && pendingId === acceptConfirm.id}
              disabled={pendingId !== null}
              onClick={async () => {
                if (!acceptConfirm) return
                const ok = await accept(acceptConfirm.id)
                setAcceptConfirm(null)
                if (!ok) return
                router.refresh()
                setActiveTab('my-reviews')
                setConfirmModal('accepted')
              }}
            >
              Accept review
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={showSubmittedModal} onClose={() => setShowSubmittedModal(false)}>
        <div
          onClick={e => e.stopPropagation()}
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm bg-surface-card rounded-lg shadow-4 p-6"
        >
          <button
            type="button"
            onClick={() => setShowSubmittedModal(false)}
            aria-label="Close"
            className="absolute top-4 right-4 text-text-muted hover:text-text-primary transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 4L4 12M4 4l8 8" />
            </svg>
          </button>
          <p className="text-body-md text-text-primary pr-6">
            Your review was successfully submitted.
          </p>
        </div>
      </Modal>

      <Modal open={confirmModal !== null} onClose={() => setConfirmModal(null)}>
        <div
          onClick={e => e.stopPropagation()}
          className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm bg-surface-card rounded-lg shadow-4 p-6"
        >
          <button
            type="button"
            onClick={() => setConfirmModal(null)}
            aria-label="Close"
            className="absolute top-4 right-4 text-text-muted hover:text-text-primary transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
          <p className="text-body-md text-text-primary pr-6">
            {confirmModal === 'accepted'
              ? 'Assignment accepted. You can find it in your Active Reviews tab.'
              : 'Assignment declined. It has been removed from your task pool.'}
          </p>
        </div>
      </Modal>
    </DashboardShell>
  )
}
