'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type {
  ApiError, AssignInput, Assignment, Book, BookRubric, ContactLog, CycleEvent, Dashboard, DistrictOverview, Draft, Institution, IsoDay, Notice, Result,
  ReviewerCandidate, SubmissionChanges, Tab,
} from '@/lib/coordinator/types'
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
import { ConfirmationDialog } from '@/components/ui/ConfirmationDialog'
import { DraftCard } from '@/components/patterns/DraftCard'
import { SubmissionModal } from '@/app/author/components/SubmissionModal'
import { CoordinatorReviewCard } from './CoordinatorReviewCard'
import { RubricAssignments } from './RubricAssignments'
import { CycleHistoryPanel } from './CycleHistoryPanel'
import { BookActionBar, type BookAction } from './BookActionBar'
import { EditSubmissionDialog } from './EditSubmissionDialog'
import { AssignReviewerDialog, type AskAvailabilityInput, type CandidateFilters } from './AssignReviewerDialog'
import { EmailDraftDialog } from './EmailDraftDialog'
import { DueDateDialog } from './DueDateDialog'
import { CloseCycleDialog } from './CloseCycleDialog'
import { AuthorEmailDialog } from './AuthorEmailDialog'
import { CollegeSwitcher } from './CollegeSwitcher'
import { DistrictAccess } from './DistrictAccess'
import { DistrictColleges } from './DistrictColleges'
import { isDistrictView, viewFor, type DashboardView } from './dashboardView'
import type { AssignmentAction } from './AssignmentRow'
import { authorReminderDraft, availabilityDraft, checkInDraft, reminderDraft, type EmailDraft } from './emailDrafts'
import { pageLabel } from './coordinatorFormat'
import {
  acceptSubmission, assignReviewer, closeCycle, loadHistory, logContact, reassignReviewer, registerSubmission,
  removeReviewer, searchReviewers, setDueDate, updateSubmission,
} from '../contract-actions'
// Drafts are the coordinator's own unfinished submissions, saved by SubmissionModal
// in the review service; the contract lists them (Dashboard.drafts) but has no
// delete, so the existing action is used.
import { deleteDraft } from '../actions'

// The literal `id: '…'` entries are checked against the contract's TABS
// (tests/coordinator/contract-doc.test.ts).
/** What an empty tab will hold, following the contract's rule for each tab. */
const EMPTY_TAB: Record<Tab, string> = {
  'need-assignment': 'New submissions, and books with a rubric that has no reviewer, appear here.',
  'under-review': 'Books with a reviewer who has not finished yet appear here.',
  'need-approval': 'Books with a submitted review for you to check appear here.',
  'approved': 'Books whose reviews are all approved appear here.',
  'closed': 'Books whose review cycle is closed appear here.',
}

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

/** Every book action is wired (Parts 2, 4 and 6). */
const BOOK_ACTIONS: BookAction[] = ['edit', 'accept', 'remind_author', 'author_email', 'close']

/** Every reviewer-row action is wired (Parts 3 to 5). */
const ROW_ACTIONS: AssignmentAction[] = ['review', 'check_in', 'remind', 'change_date', 'reassign', 'remove']

/** The Assign dialog, open for one rubric of one book; with `reassigning`, it hands that work over. */
interface AssignState {
  book: Book
  rubric: BookRubric
  reassigning?: Assignment
}

/** The Close cycle confirmation, after the contract answered CONFLICT with open work. */
interface ClosingState {
  book: Book
  /** null until the contract has answered CONFLICT with what would be cancelled. */
  openWork: NonNullable<ApiError['openWork']> | null
  submitting: boolean
  error: ApiError | null
}

interface DraftState {
  draft: EmailDraft
  logging: boolean
  logError: ApiError | null
}

interface HistoryState {
  events: CycleEvent[] | null
  loading: boolean
  error: string | null
}

/** What the last write on a book came back with. Shown in the card's footer. */
interface Feedback {
  error: ApiError | null
  notices: Notice[]
  success: string | null
}

interface CoordinatorDashboardClientProps {
  /** null when getDashboard failed; `error` says why. */
  dashboard: Dashboard | null
  notices: Notice[]
  error: ApiError | null
  initialTab: Tab
  initialBookId: string | null
  initialHistory: Result<CycleEvent[]> | null
  /** Part 9: every college of the district, for a district account. null for everyone else. */
  overview: Result<DistrictOverview> | null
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

/**
 * Keeps `?tab=` and `?book=` in the address bar without a navigation. The state
 * is null on purpose: Next patches replaceState and only syncs its router when
 * the state is not its own, and without that sync the next router.refresh()
 * puts the old URL back.
 */
function syncUrl(tab: Tab, bookId: string | null) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('tab', tab)
  if (bookId) url.searchParams.set('book', bookId)
  else url.searchParams.delete('book')
  window.history.replaceState(null, '', url)
}

/** Opens another page of the dashboard through `?view=`, without a request (see syncUrl). */
function syncView(view: DashboardView) {
  const url = new URL(window.location.href)
  url.searchParams.set('view', view)
  window.history.replaceState(null, '', url)
}

/**
 * ST-11: the screening page for one review, under this dashboard's own path
 * (/coordinator or the dev preview), with the tab to come back to.
 */
function reviewHref(book: Book, a: Assignment, reviewId: string, tab: Tab) {
  const here = new URL(window.location.href)
  // The assignment id too: a returned review loses its reviewId, and the page
  // still has to show what happened after the decision or on a reload.
  const params = new URLSearchParams({ review: reviewId, assignment: a.assignmentId, tab })
  const college = here.searchParams.get('college')
  if (college) params.set('college', college)
  return `${here.pathname.replace(/\/$/, '')}/review/${book.id}?${params}`
}

/** The dashboard of one college, keeping the path (/coordinator or the dev preview). */
function collegeHref(path: string, college: Institution, view: DashboardView) {
  return `${path}?${new URLSearchParams({ college: college.id, view })}`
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

/** The pages a submission covers (ST-2): every link, main link first. */
function BookPages({ book }: { book: Book }) {
  if (book.pages.length === 0) {
    return (
      <p className="text-body-sm text-text-muted">
        Pages: {book.fileType === 'pdf' ? 'the whole PDF' : 'the whole book'} (pages cannot be chosen for this format).
      </p>
    )
  }
  return (
    <details className="text-body-sm">
      <summary className="cursor-pointer text-text-secondary hover:text-text-primary">
        {book.pages.length} page{book.pages.length > 1 ? 's' : ''}
      </summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-text-secondary">
        {book.pages.map(p => (
          <li key={p.url}>
            <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-text-primary hover:underline">{pageLabel(p)}</a>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function CoordinatorDashboardClient({
  dashboard,
  notices,
  error,
  initialTab,
  initialBookId,
  initialHistory,
  overview,
  membersTable,
}: CoordinatorDashboardClientProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [activeTab, setActiveTab] = useState<Tab>(initialTab)
  // Read from the URL only, so links, the Back button and a reload always agree with it.
  const params = useSearchParams()
  const view = viewFor(dashboard?.access ?? 'coordinator', {
    view: params.get('view'), college: params.get('college'), tab: params.get('tab'), book: params.get('book'),
  })
  const [search, setSearch] = useState('')
  const [needsMe, setNeedsMe] = useState(false)
  const [openBookId, setOpenBookId] = useState<string | null>(initialBookId)
  const [history, setHistory] = useState<HistoryState>(() => historyFromResult(initialHistory))
  const [busy, setBusy] = useState<Record<string, BookAction | undefined>>({})
  const [feedback, setFeedback] = useState<Record<string, Feedback | undefined>>({})
  const [editing, setEditing] = useState<Book | null>(null)
  const [assign, setAssign] = useState<AssignState | null>(null)
  const [filters, setFilters] = useState<CandidateFilters>({})
  const [candidates, setCandidates] = useState<ReviewerCandidate[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(false)
  const [assignError, setAssignError] = useState<ApiError | null>(null)
  // Kept apart from assignError so a later successful search clears it.
  const [searchError, setSearchError] = useState<ApiError | null>(null)
  const [assignSubmitting, setAssignSubmitting] = useState<'assign' | 'ask' | null>(null)
  const [rowBusy, setRowBusy] = useState<Record<string, AssignmentAction | undefined>>({})
  const [draft, setDraft] = useState<DraftState | null>(null)
  const [dueDate, setDueDateFor] = useState<{ book: Book; assignment: Assignment } | null>(null)
  const [closing, setClosing] = useState<ClosingState | null>(null)
  // Part 6 (ST-1): submit for an author, drafts, author email
  const [submitting, setSubmitting] = useState<{ draftId: string | null } | null>(null)
  const [authorEmailFor, setAuthorEmailFor] = useState<Book | null>(null)
  const [deletingDraft, setDeletingDraft] = useState<Draft | null>(null)
  const [draftBusy, setDraftBusy] = useState(false)
  const [pageFeedback, setPageFeedback] = useState<{ success: string | null; error: string | null; notices: Notice[] } | null>(null)
  const searchSeq = useRef(0)
  const [, startTransition] = useTransition()
  const [switchingCollege, startSwitch] = useTransition()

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

  const fetchHistory = useCallback((bookId: string) => {
    setHistory({ events: null, loading: true, error: null })
    startTransition(async () => {
      const result = await loadHistory(bookId)
      // Ignore a late answer for a card that is no longer the open one.
      setHistory(prev => (prev.loading ? historyFromResult(result) : prev))
    })
  }, [])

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
    syncUrl(activeTab, book.id)
    fetchHistory(book.id)
  }, [activeTab, openBookId, fetchHistory])

  /** Records a write's outcome on its card and refreshes what it changed. */
  const settle = useCallback((book: Book, result: Result<Book>, success: string) => {
    setFeedback(f => ({
      ...f,
      [book.id]: result.ok
        ? { error: null, notices: result.notices, success }
        : { error: result.error, notices: [], success: null },
    }))
    if (result.ok) {
      router.refresh()
      if (openBookId === book.id) fetchHistory(book.id)
    }
    return result
  }, [router, openBookId, fetchHistory])

  // ST-12: a closed book leaves its tab, so follow it to Closed and keep it open.
  const settleClose = useCallback((book: Book, result: Result<Book>) => {
    settle(book, result, 'Cycle closed. Released reviews stay visible to the author.')
    if (result.ok) {
      setActiveTab('closed')
      setOpenBookId(book.id)
      syncUrl('closed', book.id)
    }
  }, [settle])

  /** Shows an email draft and records once that it was shown (Parts 3, 4, 6). */
  const showDraft = useCallback(async (book: Book, email: EmailDraft, log: ContactLog) => {
    setDraft({ draft: email, logging: true, logError: null })
    const result = await logContact(log)
    setDraft(d => (d && d.draft === email ? { ...d, logging: false, logError: result.ok ? null : result.error } : d))
    if (result.ok) {
      router.refresh()
      if (openBookId === book.id) fetchHistory(book.id)
    }
  }, [router, openBookId, fetchHistory])

  const handleBookAction = useCallback(async (action: BookAction, book: Book) => {
    if (action === 'edit') {
      setEditing(book)
      return
    }
    if (action === 'remind_author') {
      const origin = typeof window === 'undefined' ? '' : window.location.origin
      await showDraft(book, authorReminderDraft({ origin }, book, dashboard?.institution.name ?? ''), { kind: 'author_reminded', documentId: book.id })
      return
    }
    if (action === 'author_email') {
      setAuthorEmailFor(book)
      return
    }
    if (action === 'accept') {
      setBusy(b => ({ ...b, [book.id]: 'accept' }))
      try {
        settle(book, await acceptSubmission(book.id), 'Submission accepted. Reviewers can be assigned now.')
      } finally {
        setBusy(b => ({ ...b, [book.id]: undefined }))
      }
      return
    }
    if (action === 'close') {
      // Closing cannot be undone, so it is always confirmed first.
      setClosing({ book, openWork: null, submitting: false, error: null })
    }
  }, [settle, showDraft, dashboard])

  // First confirm: closeCycle as is. If the contract reports open work, the dialog
  // shows what would be cancelled, and the second confirm cancels it.
  const confirmClose = useCallback(async () => {
    if (!closing) return
    const { book, openWork } = closing
    setClosing(c => c && { ...c, submitting: true, error: null })
    const result = await closeCycle(book.id, openWork ? { cancelOpenWork: true } : undefined)
    if (result.ok) {
      setClosing(null)
      settleClose(book, result)
    } else if (!openWork && result.error.code === 'CONFLICT' && result.error.openWork) {
      setClosing(c => c && { ...c, openWork: result.error.openWork ?? null, submitting: false })
    } else {
      setClosing(c => c && { ...c, submitting: false, error: result.error })
    }
  }, [closing, settleClose])

  const saveEdit = useCallback(async (changes: SubmissionChanges) => {
    if (!editing) throw new Error('No book is being edited')
    const result = await updateSubmission(editing.id, changes)
    if (result.ok) settle(editing, result, 'Details saved.')
    return result
  }, [editing, settle])

  // ── Part 3: assign ──────────────────────────────────────────────────────

  const openAssign = useCallback((book: Book, rubric: BookRubric, reassigning?: Assignment) => {
    setFilters({})
    setCandidates([])
    setAssignError(null)
    setSearchError(null)
    setAssign({ book, rubric, reassigning })
  }, [])

  // Candidates follow the open rubric and the filters, with a short pause while typing.
  useEffect(() => {
    if (!assign) return
    const seq = ++searchSeq.current
    setCandidatesLoading(true)
    const timer = setTimeout(async () => {
      const result = await searchReviewers({ documentId: assign.book.id, rubricId: assign.rubric.rubricId, ...filters })
      if (seq !== searchSeq.current) return
      setCandidatesLoading(false)
      if (result.ok) { setCandidates(result.data); setSearchError(null) }
      else { setCandidates([]); setSearchError(result.error) }
    }, 250)
    return () => clearTimeout(timer)
  }, [assign, filters])

  // Gap 1 in the inventory: the contract has no discipline list, so the filter
  // offers the disciplines of the people found so far.
  const disciplines = useMemo(
    () => [...new Set(candidates.flatMap(c => [c.primaryDiscipline, ...c.expertiseTags]).filter((d): d is string => !!d))].sort(),
    [candidates],
  )

  const handleAssign = useCallback(async (input: AssignInput) => {
    if (!assign) return
    setAssignSubmitting('assign')
    setAssignError(null)
    const old = assign.reassigning
    const result = old
      ? await reassignReviewer(old.assignmentId, { reviewer: input.reviewer, compensation: input.compensation })
      : await assignReviewer(input)
    setAssignSubmitting(null)
    if (result.ok) {
      setAssign(null)
      settle(assign.book, result, old
        ? `${old.reviewer.name}’s work reassigned. The new reviewer has been asked to accept.`
        : 'Reviewer assigned. They have been asked to accept.')
    } else {
      // ST-10: when a check fails, the old reviewer stays and the dialog says why.
      setAssignError(result.error)
    }
  }, [assign, settle])

  const handleAsk = useCallback(({ people, pages, dueAt }: AskAvailabilityInput) => {
    if (!assign) return
    const { book, rubric } = assign
    const origin = typeof window === 'undefined' ? '' : window.location.origin
    const email = availabilityDraft({ origin }, book, rubric, people.map(p => ({ ...p.person, userId: p.person.id })), pages, dueAt)
    setAssign(null)
    void showDraft(book, email, { kind: 'availability_asked', documentId: book.id, rubricId: rubric.rubricId, pages, dueAt })
  }, [assign, showDraft])

  // ── Part 4: follow up ───────────────────────────────────────────────────

  const handleRowAction = useCallback(async (action: AssignmentAction, assignment: Assignment, book: Book) => {
    const rubric = book.rubrics.find(r => r.assignments.some(a => a.assignmentId === assignment.assignmentId))
    if (!rubric) return
    const origin = typeof window === 'undefined' ? '' : window.location.origin
    switch (action) {
      case 'review':
        if (assignment.reviewId) router.push(reviewHref(book, assignment, assignment.reviewId, activeTab))
        return
      case 'check_in':
        return showDraft(book, checkInDraft({ origin }, book, rubric, assignment), { kind: 'check_in_sent', assignmentId: assignment.assignmentId })
      case 'remind':
        return showDraft(book, reminderDraft({ origin }, book, rubric, assignment), { kind: 'reminder_sent', assignmentId: assignment.assignmentId })
      case 'change_date':
        setDueDateFor({ book, assignment })
        return
      case 'reassign':
        openAssign(book, rubric, assignment)
        return
      case 'remove':
        setRowBusy(b => ({ ...b, [assignment.assignmentId]: action }))
        try {
          settle(book, await removeReviewer(assignment.assignmentId), `${assignment.reviewer.name} removed from ${book.title}.`)
        } finally {
          setRowBusy(b => ({ ...b, [assignment.assignmentId]: undefined }))
        }
        return
      default:
        return
    }
  }, [settle, showDraft, openAssign, router, activeTab])

  const saveDueDate = useCallback(async (dueAt: IsoDay | null) => {
    if (!dueDate) throw new Error('No assignment is being edited')
    const { book, assignment } = dueDate
    const result = await setDueDate(assignment.assignmentId, dueAt)
    if (result.ok) {
      settle(book, result, dueAt ? `${assignment.reviewer.name}’s due date moved.` : `${assignment.reviewer.name}’s due date removed.`)
    }
    return result
  }, [dueDate, settle])

  // ── Part 6: submit for an author ───────────────────────────────────────

  const saveAuthorEmail = useCallback(async (authorEmail: string) => {
    if (!authorEmailFor || !dashboard) throw new Error('No book is being edited')
    const result = await registerSubmission(authorEmailFor.id, { authorEmail, institutionId: dashboard.institution.id })
    if (result.ok) settle(authorEmailFor, result, `Author email set to ${authorEmail}.`)
    return result
  }, [authorEmailFor, dashboard, settle])

  /** SubmissionModal saved the book; now name the author and the college shown. */
  const onSubmitted = useCallback(async (documentId: string, authorEmail: string) => {
    if (!dashboard) return { ok: false as const, message: 'The dashboard is not loaded.' }
    const result = await registerSubmission(documentId, { authorEmail, institutionId: dashboard.institution.id })
    if (!result.ok) {
      return { ok: false as const, message: result.error.message, field: result.error.code === 'VALIDATION' ? result.error.field : undefined }
    }
    // Submitting saves a new book, so the draft it came from would stay and could be sent again.
    const draftId = submitting?.draftId
    const draftLeft = draftId ? await deleteDraft(draftId).then(() => false, () => true) : false
    setPageFeedback({ success: `“${result.data.title}” submitted for ${authorEmail}. It is under Need Assignment, waiting to be accepted.`, error: draftLeft ? 'Its draft could not be removed. Delete it below, so the book is not submitted twice.' : null, notices: result.notices })
    setActiveTab('need-assignment')
    setOpenBookId(result.data.id)
    syncUrl('need-assignment', result.data.id)
    fetchHistory(result.data.id)
    router.refresh()
    return { ok: true as const }
  }, [dashboard, submitting, fetchHistory, router])

  const confirmDeleteDraft = useCallback(async () => {
    if (!deletingDraft) return
    setDraftBusy(true)
    try {
      await deleteDraft(deletingDraft.id)
      setPageFeedback({ success: `Draft “${deletingDraft.title}” deleted.`, error: null, notices: [] })
      router.refresh()
    } catch (err) {
      setPageFeedback({ success: null, error: err instanceof Error ? err.message : 'The draft could not be deleted.', notices: [] })
    } finally {
      setDraftBusy(false)
      setDeletingDraft(null)
    }
  }, [deletingDraft, router])

  const sidebar = (
    <DashboardSidebar
      title="Coordinator Workspace"
      activeItem={view}
      top={dashboard && dashboard.switchableInstitutions.length > 1 && (
        <CollegeSwitcher
          current={dashboard.institution}
          options={dashboard.switchableInstitutions}
          accessLabel={dashboard.access === 'district' ? 'District' : 'Coordinator'}
          onSwitch={college => startSwitch(() => router.push(collegeHref(pathname, college, view === 'members' ? 'members' : 'books')))}
          disabled={switchingCollege}
        />
      )}
      // Not on the district pages, where it would not be clear which college gets the book.
      ctaLabel={dashboard && !isDistrictView(view) ? 'Submit a book' : undefined}
      onCtaClick={() => setSubmitting({ draftId: null })}
      items={[
        ...(overview ? [{ id: 'all', label: 'All colleges' }] : []),
        { id: 'books', label: 'Review Management' },
        { id: 'members', label: 'Members' },
        ...(overview ? [{ id: 'access', label: 'Access' }] : []),
      ]}
      onNavigate={id => syncView(id as DashboardView)}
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

  const footerFor = (book: Book) => {
    const fb = feedback[book.id]
    return (
      <div className="flex flex-col gap-3">
        <BookPages book={book} />
        {fb?.error && (
          <Banner
            tone="error"
            title={ERROR_TITLES[fb.error.code]}
            onDismiss={() => setFeedback(f => ({ ...f, [book.id]: undefined }))}
          >
            {fb.error.message}{fb.error.code === 'CONFLICT' && ' Reload to see the current state.'}
          </Banner>
        )}
        {fb?.success && (
          <Banner tone="success" onDismiss={() => setFeedback(f => ({ ...f, [book.id]: undefined }))}>{fb.success}</Banner>
        )}
        {fb?.notices.map(n => <Banner key={n.code + n.message} tone="warning">{n.message}</Banner>)}
        <BookActionBar
          book={book}
          available={BOOK_ACTIONS}
          busyAction={busy[book.id] ?? null}
          onAction={handleBookAction}
        />
      </div>
    )
  }

  return (
    <DashboardShell sidebar={<div className="h-full" inert={switchingCollege}>{sidebar}</div>} rightPanel={isDistrictView(view) ? undefined : rightPanel}>
      {/* The old college stays on screen until the new one arrives: dimmed, and not clickable (nor is the sidebar, where Submit would open for it). */}
      <div className={`px-8 py-8 ${switchingCollege ? 'opacity-60' : ''}`} aria-busy={switchingCollege} inert={switchingCollege}>

        {view === 'all' && overview && (
          <>
            {header('All colleges', overview.ok ? `What is happening at every college of ${overview.data.district.name}. Open one to work in it.` : 'Every college of your district.')}
            <DistrictColleges overview={overview} collegeHref={college => collegeHref(pathname, college, 'books')} />
          </>
        )}

        {view === 'access' && overview && dashboard && (
          <>
            {header('Access', 'Who can manage reviews, and at which college.')}
            <DistrictAccess overview={overview} meId={dashboard.me.id} />
          </>
        )}

        {view === 'books' && (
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
            {pageFeedback?.success && (
              <Banner tone="success" className="mb-4" onDismiss={() => setPageFeedback(null)}>{pageFeedback.success}</Banner>
            )}
            {pageFeedback?.error && (
              <Banner tone="error" className="mb-4" onDismiss={() => setPageFeedback(null)}>{pageFeedback.error}</Banner>
            )}
            {pageFeedback?.notices.map(n => (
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

                {/* ST-1: the coordinator's own unfinished submissions, above Need Assignment */}
                {activeTab === 'need-assignment' && dashboard.drafts.length > 0 && (
                  <section className="mb-6" aria-label="Your drafts">
                    <h2 className="mb-2 text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">
                      Your drafts · {dashboard.drafts.length}
                    </h2>
                    <div className="space-y-3">
                      {dashboard.drafts.map(d => (
                        <DraftCard
                          key={d.id}
                          {...d}
                          onContinue={() => setSubmitting({ draftId: d.id })}
                          onDelete={() => setDeletingDraft(d)}
                          deleteDisabled={draftBusy}
                        />
                      ))}
                    </div>
                  </section>
                )}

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
                  <EmptyState message="Nothing here yet." sub={EMPTY_TAB[activeTab]} />
                ) : shown.length === 0 ? (
                  <div className="flex flex-col items-center gap-3">
                    <EmptyState className="w-full" message="Nothing matches." sub="Try another search, or show every book." />
                    {filtered && (
                      <Button size="sm" variant="secondary" onClick={() => { setSearch(''); setNeedsMe(false) }}>
                        Clear search and filter
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {shown.map(book => (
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
                              readOnly={book.closedAt !== null}
                              canAssign={book.acceptedAt !== null}
                              available={ROW_ACTIONS}
                              busy={rowBusy}
                              onAssign={r => openAssign(book, r)}
                              onAction={(action, assignment) => { void handleRowAction(action, assignment, book) }}
                            />
                          )}
                          footer={footerFor(book)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {view === 'members' && (
          <>
            {header('Members', dashboard
              ? `${dashboard.institution.name}’s reviewers, their training, and the work they do for other colleges.`
              : 'View everyone in your organization and their reviewer expertise.')}
            {membersTable}
          </>
        )}

      </div>

      {dashboard && editing && (
        <EditSubmissionDialog
          key={editing.id}
          open
          book={editing}
          rubrics={dashboard.rubrics}
          onClose={() => setEditing(null)}
          onSave={saveEdit}
        />
      )}

      {dashboard && assign && (
        <AssignReviewerDialog
          key={`${assign.book.id}:${assign.rubric.rubricId}:${assign.reassigning?.assignmentId ?? ''}`}
          reassigning={assign.reassigning ?? null}
          open
          onClose={() => setAssign(null)}
          book={assign.book}
          rubric={assign.rubric}
          managingInstitution={dashboard.institution}
          candidates={candidates}
          candidatesLoading={candidatesLoading}
          filters={filters}
          onFiltersChange={setFilters}
          disciplines={disciplines}
          rubrics={dashboard.rubrics}
          institutions={dashboard.allInstitutions}
          onAssign={input => { void handleAssign(input) }}
          onAskAvailability={input => { void handleAsk(input) }}
          submitting={assignSubmitting}
          error={assignError ?? searchError}
        />
      )}

      {draft && (
        <EmailDraftDialog
          open
          onClose={() => setDraft(null)}
          draft={draft.draft}
          logging={draft.logging}
          logError={draft.logError}
        />
      )}

      {dueDate && (
        <DueDateDialog
          key={dueDate.assignment.assignmentId}
          open
          onClose={() => setDueDateFor(null)}
          assignment={dueDate.assignment}
          bookTitle={dueDate.book.title}
          onSave={saveDueDate}
        />
      )}

      {closing && (
        <CloseCycleDialog
          open
          onClose={() => setClosing(null)}
          book={closing.book}
          openWork={closing.openWork}
          submitting={closing.submitting}
          error={closing.error}
          onConfirm={() => { void confirmClose() }}
        />
      )}

      {dashboard && authorEmailFor && (
        <AuthorEmailDialog
          key={authorEmailFor.id}
          open
          onClose={() => setAuthorEmailFor(null)}
          book={authorEmailFor}
          onSave={saveAuthorEmail}
        />
      )}

      {dashboard && submitting && (
        <SubmissionModal
          key={submitting.draftId ?? 'new'}
          isOpen
          onClose={() => setSubmitting(null)}
          rubrics={dashboard.rubrics.map(r => ({ id: r.id, title: r.title, description: null }))}
          customSubjectMatters={[]}
          displayName=""
          authorInstitution={dashboard.institution.name}
          documentId={submitting.draftId ?? undefined}
          coordinator={{ onSubmitted }}
        />
      )}

      <ConfirmationDialog
        isOpen={deletingDraft !== null}
        onClose={() => setDeletingDraft(null)}
        title="Delete draft?"
        message={deletingDraft ? `“${deletingDraft.title}” will be removed. This cannot be undone.` : ''}
        confirmLabel="Keep draft"
        discardLabel="Delete"
        onConfirm={() => setDeletingDraft(null)}
        onDiscard={() => { void confirmDeleteDraft() }}
      />
    </DashboardShell>
  )
}
