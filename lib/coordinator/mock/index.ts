// In-memory implementation of CoordinatorApi. It enforces the same rules the real backend must.
import type { CoordinatorApi } from '../api'
import {
  LICENSES, PAYERS, TABS,
  type AccessGrant, type ApiError, type Assignment, type AssignInput, type AssignmentState, type AttentionReason, type Book, type BookRubric,
  type Compensation, type Contact, type CycleEvent, type DistrictOverview, type ErrorCode, type EventType, type Id, type InstitutionReviewer,
  type MyAssignment, type Notice, type Page, type Person, type Result, type ReviewerCandidate, type RubricStatus, type Tab, type TrainingStatus,
} from '../types'
import { CC_LICENSE_LABELS, EXPERT_DOMAIN_LABELS, type ExpertDomain } from '@/types'
import { createFixtures, MOCK_NOW, type MockAssignment, type MockDb, type MockDoc, type MockGrant, type MockUser } from './fixtures'

const ENDED: AssignmentState[] = ['declined', 'removed', 'cancelled']
const WORKING: AssignmentState[] = ['awaiting_acceptance', 'not_started', 'in_progress', 'returned']
// Least advanced first. A rubric shows its least advanced reviewer.
const STATUS_OF: [AssignmentState[], RubricStatus][] = [
  [['awaiting_acceptance', 'not_started'], 'assigned'], [['in_progress', 'returned'], 'under-review'],
  [['submitted'], 'review-submitted'], [['released'], 'feedback-ready'],
]
export const INACTIVE_DAYS = 7

class Fail extends Error {
  constructor(readonly error: ApiError) { super(error.message) }
}
const fail = (code: ErrorCode, message: string, more: Partial<ApiError> = {}): never => {
  throw new Fail({ code, message, ...more })
}
const byName = <T extends { name: string }>(list: T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name))
/** Stored emails have no spaces; typed ones can. */
const same = (stored: string, typed: string) => stored.toLowerCase() === typed.trim().toLowerCase()
// Stored values are a known key or free text. People see the label.
const label = (v: string) => EXPERT_DOMAIN_LABELS[v as ExpertDomain] ?? v
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

export interface MockOptions {
  /** Signed-in user id, or null for signed out. */
  userId?: Id | null
  now?: () => string
  db?: MockDb
  /** Makes every automatic email fail, to exercise notices. */
  emailFails?: boolean
}

export function createMockApi(options: MockOptions = {}): CoordinatorApi {
  const db = options.db ?? createFixtures()
  const now = options.now ?? (() => MOCK_NOW)
  const today = () => now().slice(0, 10)
  const userId = options.userId === undefined ? 'jordan' : options.userId

  const run = async <T>(work: (notices: Notice[]) => T): Promise<Result<T>> => {
    const notices: Notice[] = []
    try {
      return { ok: true, data: structuredClone(work(notices)), notices }
    } catch (e) {
      if (e instanceof Fail) return { ok: false, error: e.error }
      throw e
    }
  }
  const nextId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`
  const email = (notices: Notice[]) => {
    if (options.emailFails) notices.push({ code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' })
  }

  // ── Lookups and permissions ──
  const me = (): MockUser => db.users.find((u) => u.id === userId) ?? fail('NOT_AUTHENTICATED', 'Please sign in.')
  const userOf = (id: Id | null) => db.users.find((u) => u.id === id) ?? null
  const inst = (id: Id | null) => {
    const i = db.institutions.find((x) => x.id === id)
    return i ? { id: i.id, name: i.name } : null
  }
  const myGrants = () => { const u = me(); return db.grants.filter((g) => g.userId === u.id && !g.revokedAt) }
  const canManage = (institutionId: Id) => {
    const college = db.institutions.find((i) => i.id === institutionId)
    return myGrants().some((g) => g.institutionId === institutionId || (g.districtId !== null && g.districtId === college?.districtId))
  }
  const manageable = () => byName(db.institutions.filter((i) => canManage(i.id)))
  const requireCollege = (institutionId?: Id) => {
    const list = manageable()
    if (list.length === 0) fail('FORBIDDEN', 'You do not have coordinator access.')
    const id = institutionId ?? list.find((i) => i.id === me().institutionId)?.id ?? list[0].id
    if (!list.some((i) => i.id === id)) fail('FORBIDDEN', 'You do not have access to this college.')
    return id
  }
  const myDistrict = () => {
    const id = myGrants().find((g) => g.districtId)?.districtId
    return db.districts.find((d) => d.id === id) ?? fail('FORBIDDEN', 'Only a district account can do this.')
  }
  const rubric = (id: Id) => {
    const r = db.rubrics.find((x) => x.id === id) ?? fail('NOT_FOUND', 'Rubric not found.')
    return { id: r.id, title: r.title }
  }
  const person = (u: MockUser): Person => ({ id: u.id, name: u.name, email: u.email, institution: inst(u.institutionId) })
  const managed = (docId: Id): MockDoc => {
    me()
    const d = db.docs.find((x) => x.id === docId) ?? fail('NOT_FOUND', 'Book not found.')
    if (!canManage(d.managingId)) fail('FORBIDDEN', 'Another college manages this book.')
    return d
  }
  const managedOpen = (docId: Id) => {
    const d = managed(docId)
    if (d.closedAt) fail('CONFLICT', 'This cycle is closed.')
    return d
  }
  const managedActive = (docId: Id) => {
    const d = managedOpen(docId)
    if (!d.acceptedAt) fail('CONFLICT', 'Accept the submission first.')
    return d
  }
  const assignmentById = (id: Id): MockAssignment => db.assignments.find((a) => a.id === id) ?? fail('NOT_FOUND', 'Assignment not found.')
  const assignmentOfReview = (id: Id): MockAssignment => db.assignments.find((a) => a.reviewId === id) ?? fail('NOT_FOUND', 'Review not found.')
  const event = (docId: Id, type: EventType, a: { rubricId: Id; reviewer?: { name: string } } | null = null, change: CycleEvent['change'] = null) =>
    db.events.push({ id: nextId('ev'), docId, at: now(), actorName: me().name, type, rubric: a ? rubric(a.rubricId) : null, reviewerName: a?.reviewer?.name ?? null, change })

  // ── Views ──
  const trainingOf = (reviewerId: Id | null, rubricId: Id): TrainingStatus => {
    const on = (r: Id | null) => db.training.find((t) => reviewerId !== null && t.reviewerId === reviewerId && t.rubricId === r)?.completedOn ?? null
    return { hubCompletedOn: on(null), rubricCompletedOn: on(rubricId) }
  }
  const rubricsByTitle = () => db.rubrics.map((r) => rubric(r.id)).sort((a, b) => a.title.localeCompare(b.title))
  const institutionReviewer = (u: MockUser): InstitutionReviewer => ({
    person: person(u), hubCompletedOn: trainingOf(u.id, '').hubCompletedOn,
    rubrics: rubricsByTitle().map((r) => ({ rubric: r, completedOn: trainingOf(u.id, r.id).rubricCompletedOn })),
  })
  const contact = (r: MockAssignment['reviewer']): Contact => ({ userId: r.userId, name: r.name, email: r.email, institution: inst(r.institutionId) })
  const pagesView = (d: MockDoc, urls: string[] | null): Page[] | null => urls && urls.map((url) => d.pages.find((p) => p.url === url) ?? { url, title: null })
  const isCurrent = (a: MockAssignment) => !ENDED.includes(a.state)
  const attentionOf = (a: MockAssignment, d: MockDoc): AttentionReason[] => {
    if (d.closedAt || !isCurrent(a)) return []
    const out: AttentionReason[] = []
    const working = WORKING.includes(a.state)
    if (working && a.dueAt && a.dueAt < today()) out.push('overdue')
    const since = a.progress?.lastActivityAt ?? a.assignedAt
    if (working && Date.parse(now()) - Date.parse(since) >= INACTIVE_DAYS * 86_400_000) out.push('inactive')
    if (a.state === 'submitted') out.push('to_screen')
    return out
  }
  const assignmentView = (a: MockAssignment, d: MockDoc): Assignment => ({
    assignmentId: a.id, reviewer: contact(a.reviewer), creditInstitution: inst(a.creditId), compensation: a.compensation,
    training: trainingOf(a.reviewer.userId, a.rubricId), state: a.state, pages: pagesView(d, a.pages), dueAt: a.dueAt, attention: attentionOf(a, d),
    timeline: { assignedAt: a.assignedAt, acceptedAt: a.acceptedAt, startedAt: a.startedAt, submittedAt: a.submittedAt, releasedAt: a.releasedAt, endedAt: a.endedAt },
    declineNote: a.declineNote, returnCount: a.returnCount, returnNote: a.state === 'returned' ? a.returnNote : null, progress: a.progress,
    reviewId: a.state === 'submitted' || a.state === 'released' ? a.reviewId : null,
  })
  const ofRubric = (d: MockDoc, rubricId: Id) => db.assignments.filter((a) => a.docId === d.id && a.rubricId === rubricId)
  const rubricStatus = (d: MockDoc, current: MockAssignment[]): RubricStatus => {
    if (current.length === 0) return 'unassigned'
    const status = STATUS_OF.find(([states]) => current.some((a) => states.includes(a.state)))![1]
    return status === 'feedback-ready' && d.published ? 'published' : status
  }
  const bookRubric = (d: MockDoc, rubricId: Id): BookRubric => {
    const all = ofRubric(d, rubricId), current = all.filter(isCurrent)
    const covered = (p: Page) => current.some((a) => a.pages === null || a.pages.includes(p.url))
    const ask = db.asks.filter((x) => x.docId === d.id && x.rubricId === rubricId).at(-1)
    return {
      rubricId, rubricTitle: rubric(rubricId).title, status: rubricStatus(d, current),
      assignments: current.map((a) => assignmentView(a, d)),
      pastAssignments: all.filter((a) => !isCurrent(a)).sort((x, y) => y.endedAt!.localeCompare(x.endedAt!)).map((a) => assignmentView(a, d)),
      uncoveredPages: current.length === 0 ? [] : d.pages.filter((p) => !covered(p)),
      lastAsk: ask ? { pages: ask.pages, dueAt: ask.dueAt, askedAt: ask.askedAt } : null,
    }
  }
  const tabsOf = (d: MockDoc, rubrics: BookRubric[]): Tab[] => {
    if (d.closedAt) return ['closed']
    if (!d.acceptedAt) return ['need-assignment']
    const states = rubrics.flatMap((r) => r.assignments.map((a) => a.state))
    const open = rubrics.some((r) => r.status === 'unassigned')
    const belongs: Record<Tab, boolean> = {
      'need-assignment': open,
      'under-review': states.some((s) => WORKING.includes(s)),
      'need-approval': states.includes('submitted'),
      'approved': !open && states.every((s) => s === 'released'),
      'closed': false,
    }
    return TABS.filter((t) => belongs[t])
  }
  const authorOf = (d: MockDoc): Contact => {
    const u = userOf(d.authorId)!
    if (d.authorEmail && !same(u.email, d.authorEmail)) return { userId: null, name: d.authors, email: d.authorEmail, institution: null }
    return { userId: u.id, name: u.name, email: u.email, institution: inst(u.institutionId) }
  }
  const book = (d: MockDoc): Book => {
    const rubrics = d.rubricIds.map((id) => bookRubric(d, id)).sort((a, b) => a.rubricTitle.localeCompare(b.rubricTitle))
    const attention = new Set<AttentionReason>(rubrics.flatMap((r) => r.assignments.flatMap((a) => a.attention)))
    if (!d.closedAt && !d.acceptedAt) attention.add('to_accept')
    if (!d.closedAt && d.acceptedAt && rubrics.some((r) => r.status === 'unassigned')) attention.add('unassigned')
    const author = authorOf(d)
    return {
      id: d.id, title: d.title, platform: d.platform, authors: d.authors,
      discipline: label(d.subjectMatter), ccLicense: CC_LICENSE_LABELS[d.license],
      submittedAt: d.submittedAt, publicReview: d.publicReview, rubrics, fileType: d.fileType, author,
      submittedBy: author.userId === d.submittedById ? null : person(userOf(d.submittedById)!),
      pages: d.pages, acceptedAt: d.acceptedAt, closedAt: d.closedAt, tabs: tabsOf(d, rubrics), attention: [...attention],
    }
  }
  const booksOf = (institutionId: Id) => db.docs.filter((d) => d.managingId === institutionId)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map(book)
  const grantView = (g: MockGrant): AccessGrant => ({ grantId: g.id, person: person(userOf(g.userId)!), grantedAt: g.grantedAt, grantedByName: userOf(g.grantedById)?.name ?? null })
  const overview = (): DistrictOverview => {
    const district = myDistrict()
    const active = db.grants.filter((g) => !g.revokedAt)
    return {
      district,
      colleges: byName(db.institutions.filter((i) => i.districtId === district.id)).map((i) => {
        const books = booksOf(i.id)
        return {
          institution: inst(i.id)!,
          bookCounts: Object.fromEntries(TABS.map((t) => [t, books.filter((b) => b.tabs.includes(t)).length])) as Record<Tab, number>,
          overdueCount: books.flatMap((b) => b.rubrics.flatMap((r) => r.assignments)).filter((a) => a.attention.includes('overdue')).length,
          coordinators: active.filter((g) => g.institutionId === i.id).map(grantView),
        }
      }),
      admins: active.filter((g) => g.districtId === district.id).map(grantView),
    }
  }
  const myView = (a: MockAssignment): MyAssignment => {
    const d = db.docs.find((x) => x.id === a.docId)!
    return {
      assignmentId: a.id, documentId: d.id, rubric: rubric(a.rubricId), pages: pagesView(d, a.pages), dueAt: a.dueAt, state: a.state,
      managingInstitution: inst(d.managingId)!, returnNote: a.state === 'returned' ? a.returnNote : null,
      reviewId: a.state === 'awaiting_acceptance' ? null : a.reviewId,
      canEdit: !d.closedAt && ['not_started', 'in_progress', 'returned'].includes(a.state),
    }
  }
  const mine = () => { const u = me(); return db.assignments.filter((a) => a.reviewer.userId === u.id && isCurrent(a)) }
  const myWaiting = (docId: Id) => {
    const list = mine().filter((a) => a.docId === docId && a.state === 'awaiting_acceptance')
    return list.length ? list : fail('CONFLICT', 'There is nothing to answer here.')
  }

  // ── Rules ──
  const checkPages = (d: MockDoc, pages: string[] | null) => {
    if (pages === null) return
    if (d.pages.length === 0) fail('VALIDATION', 'Pages cannot be chosen for this book.', { field: 'pages' })
    if (pages.length === 0 || pages.some((u) => !d.pages.some((p) => p.url === u))) fail('VALIDATION', 'Choose at least one page of this book.', { field: 'pages' })
  }
  const checkDay = (dueAt: string | null) => {
    if (dueAt !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(dueAt) || dueAt < today())) fail('VALIDATION', 'Choose today or a later date.', { field: 'dueAt' })
  }
  const isAuthor = (d: MockDoc, u: { id: Id | null; email: string }) => d.authorEmail ? same(d.authorEmail, u.email) : u.id === d.authorId
  const resolve = (d: MockDoc, r: AssignInput['reviewer']): MockAssignment['reviewer'] => {
    if ('userId' in r) {
      const u = userOf(r.userId) ?? fail('NOT_FOUND', 'Person not found.')
      if (!u.roles.includes('reviewer')) fail('VALIDATION', 'This person is not a reviewer.', { field: 'reviewer' })
      if (isAuthor(d, u)) fail('VALIDATION', 'Authors cannot review their own book.', { field: 'reviewer' })
      return { userId: u.id, name: u.name, email: u.email, institutionId: u.institutionId }
    }
    if (!r.name.trim()) fail('VALIDATION', 'Enter a name.', { field: 'name' })
    if (!isEmail(r.email)) fail('VALIDATION', 'Enter a valid email.', { field: 'email' })
    if (db.users.some((u) => same(u.email, r.email))) fail('VALIDATION', 'This person already has an account. Choose them from the list.', { field: 'email' })
    if (isAuthor(d, { id: null, email: r.email })) fail('VALIDATION', 'Authors cannot review their own book.', { field: 'email' })
    return { userId: null, name: r.name.trim(), email: r.email.trim(), institutionId: r.institutionId }
  }
  // A declined person can be asked again. A locked draft cannot be replaced.
  const hasReview = (d: MockDoc, rubricId: Id, r: { userId: Id | null; email: string }) => ofRubric(d, rubricId).some((a) =>
    same(a.reviewer.email, r.email) && (isCurrent(a) || (a.state !== 'declined' && a.progress !== null)))
  const compensation = (d: MockDoc, institutionId: Id | null, c: AssignInput['compensation']): Compensation | null => {
    if (institutionId === d.managingId) return null
    if (!c || !PAYERS.includes(c.paidBy)) return fail('VALIDATION', 'Choose who pays.', { field: 'paidBy' })
    if (c.paidBy !== 'home_institution') return { paidBy: c.paidBy, homeApproval: null }
    if (!c.homeApprovalConfirmed) fail('VALIDATION', 'Confirm that the home institution approved.', { field: 'homeApprovalConfirmed' })
    return { paidBy: c.paidBy, homeApproval: { confirmedAt: now(), confirmedByName: me().name } }
  }
  const addAssignment = (d: MockDoc, rubricId: Id, pages: string[] | null, dueAt: string | null, who: AssignInput['reviewer'], pay: AssignInput['compensation']) => {
    const reviewer = resolve(d, who)
    if (hasReview(d, rubricId, reviewer)) fail('CONFLICT', 'This person already has, or had, a review for this rubric.')
    const paid = compensation(d, reviewer.institutionId, pay)
    const a: MockAssignment = {
      id: nextId('as'), docId: d.id, rubricId, pages, dueAt, reviewer, creditId: reviewer.institutionId, compensation: paid, state: 'awaiting_acceptance',
      assignedAt: now(), acceptedAt: null, startedAt: null, submittedAt: null, releasedAt: null, endedAt: null,
      declineNote: null, returnCount: 0, returnNote: null, reviewId: nextId('review'), progress: null,
    }
    db.assignments.push(a)
    return a
  }
  const end = (a: MockAssignment, state: 'removed' | 'cancelled' | 'declined') => { a.state = state; a.endedAt = now() }
  const currentOrFail = (a: MockAssignment, states: AssignmentState[], message: string) => { if (!states.includes(a.state)) fail('CONFLICT', message) }

  return {
    // ── Coordinator and district: read ──
    getDashboard: (institutionId) => run(() => {
      const id = requireCollege(institutionId), u = me()
      return {
        me: person(u), access: myGrants().some((g) => g.districtId) ? 'district' as const : 'coordinator' as const,
        institution: inst(id)!, switchableInstitutions: manageable().map((i) => inst(i.id)!), books: booksOf(id),
        drafts: db.drafts.filter((x) => x.ownerId === u.id).map((x) => ({ id: x.id, title: x.title, platform: x.platform, rubrics: x.rubricIds.map(rubric), savedAt: x.savedAt })),
        reviewers: byName(db.users.filter((x) => x.roles.includes('reviewer') && x.institutionId === id)).map(institutionReviewer),
        rubrics: rubricsByTitle(), allInstitutions: byName(db.institutions).map((i) => inst(i.id)!),
      }
    }),
    getHistory: (documentId) => run(() => {
      const d = managed(documentId)
      const received: CycleEvent = { id: `${d.id}-received`, at: d.submittedAt, actorName: userOf(d.submittedById)!.name, type: 'submission_received', rubric: null, reviewerName: null, change: null }
      const saved = db.events.filter((e) => e.docId === d.id).map(({ docId: _docId, ...e }) => e)
      return [received, ...saved].map((e, i) => ({ e, i })).sort((x, y) => y.e.at.localeCompare(x.e.at) || y.i - x.i).map((x) => x.e)
    }),
    searchReviewers: (query) => run(() => {
      const d = managed(query.documentId)
      if (!d.rubricIds.includes(query.rubricId)) fail('NOT_FOUND', 'This book does not use this rubric.')
      const text = query.text?.trim().toLowerCase() ?? ''
      return db.users
        .filter((u) => u.roles.includes('reviewer') && !isAuthor(d, u))
        .filter((u) => !text || [u.name, u.email, label(u.discipline ?? ''), ...u.expertise.map(label)].some((s) => s.toLowerCase().includes(text)))
        .filter((u) => !query.discipline || [u.discipline ?? '', ...u.expertise].some((x) => label(x) === query.discipline))
        .filter((u) => !query.specializationId || u.specializations.includes(query.specializationId))
        .filter((u) => !query.institutionId || u.institutionId === query.institutionId)
        .map((u): ReviewerCandidate => {
          const work = db.assignments.filter((a) => a.reviewer.userId === u.id)
          const active = work.filter((a) => WORKING.includes(a.state))
          const done = work.filter((a) => a.state === 'released')
          return {
            person: person(u), reviewerType: u.reviewerType, primaryDiscipline: u.discipline && label(u.discipline), expertiseTags: u.expertise.map(label),
            rubricSpecializations: u.specializations.map(rubric),
            completedByRubric: rubricsByTitle().map((r) => ({ rubric: r, count: done.filter((a) => a.rubricId === r.id).length })).filter((x) => x.count > 0),
            activeCount: active.length, nextDueAt: active.map((a) => a.dueAt).filter((x): x is string => x !== null).sort()[0] ?? null,
            training: trainingOf(u.id, query.rubricId), isOwnInstitution: u.institutionId === d.managingId, alreadyOnRubric: hasReview(d, query.rubricId, { userId: u.id, email: u.email }),
          }
        })
        .sort((a, b) => Number(b.isOwnInstitution) - Number(a.isOwnInstitution) || a.person.name.localeCompare(b.person.name))
    }),
    listHomeReviewerWork: (institutionId) => run(() => {
      const id = requireCollege(institutionId)
      return db.assignments.filter((a) => a.creditId === id && isCurrent(a)).flatMap((a) => {
        const d = db.docs.find((x) => x.id === a.docId)!
        return d.managingId === id ? [] : [{
          assignmentId: a.id, reviewer: contact(a.reviewer), forInstitution: inst(d.managingId)!, resourceTitle: d.title, rubric: rubric(a.rubricId),
          assignedAt: a.assignedAt, completedAt: a.releasedAt, compensation: a.compensation, training: trainingOf(a.reviewer.userId, a.rubricId),
        }]
      })
    }),

    // ── Coordinator and district: write ──
    registerSubmission: (documentId, input) => run((notices) => {
      const u = me()
      const d = db.docs.find((x) => x.id === documentId) ?? fail('NOT_FOUND', 'Book not found.')
      if (!canManage(input.institutionId)) fail('FORBIDDEN', 'You do not have access to this college.')
      // The submitter names the author. The managing college can correct it.
      if (d.submittedById !== u.id && !(d.authorEmail && canManage(d.managingId))) fail('FORBIDDEN', 'Only the person who submitted this book can do this.')
      if (d.closedAt) fail('CONFLICT', 'This cycle is closed.')
      if (d.authorId !== d.submittedById) fail('CONFLICT', 'The author has already joined.')
      if (d.acceptedAt && input.institutionId !== d.managingId) fail('CONFLICT', 'An accepted book cannot move to another college.')
      if (!isEmail(input.authorEmail)) fail('VALIDATION', 'Enter a valid email.', { field: 'authorEmail' })
      const author = db.users.find((x) => same(x.email, input.authorEmail))
      if (db.assignments.some((a) => a.docId === d.id && isCurrent(a) && same(a.reviewer.email, input.authorEmail))) fail('CONFLICT', 'This person is reviewing the book.')
      d.authorEmail = input.authorEmail.trim().toLowerCase(); d.managingId = input.institutionId
      if (author) d.authorId = author.id
      else email(notices)
      event(d.id, 'author_set')
      return book(d)
    }),
    updateSubmission: (documentId, changes) => run(() => {
      const d = managedOpen(documentId)
      const text = (value: string, field: string) => value.trim() || fail('VALIDATION', 'This cannot be empty.', { field })
      const next: Partial<MockDoc> = {}
      if (changes.title !== undefined) next.title = text(changes.title, 'title')
      if (changes.authors !== undefined) next.authors = text(changes.authors, 'authors')
      if (changes.subjectMatter !== undefined) next.subjectMatter = text(changes.subjectMatter, 'subjectMatter')
      if (changes.license !== undefined) next.license = LICENSES.includes(changes.license) ? changes.license : fail('VALIDATION', 'Choose a license.', { field: 'license' })
      if (changes.thirdPartyDisclosure !== undefined) next.disclosure = changes.thirdPartyDisclosure
      if (changes.sourceUrl !== undefined && changes.sourceUrl !== d.sourceUrl) {
        if (d.acceptedAt) fail('CONFLICT', 'The link cannot change after acceptance.')
        if (d.fileType === 'pdf') fail('VALIDATION', 'A PDF has no link.', { field: 'sourceUrl' })
        next.sourceUrl = /^https:\/\/\S+$/.test(changes.sourceUrl) ? changes.sourceUrl : fail('VALIDATION', 'Enter a public https link.', { field: 'sourceUrl' })
        next.pages = []
      }
      if (changes.rubricIds !== undefined) {
        const ids = [...new Set(changes.rubricIds)]
        if (ids.length === 0) fail('VALIDATION', 'Choose at least one rubric.', { field: 'rubricIds' })
        ids.forEach(rubric)
        if (d.acceptedAt && d.rubricIds.some((x) => !ids.includes(x))) fail('CONFLICT', 'Rubrics cannot be removed after acceptance.')
        next.rubricIds = ids
      }
      const show = (v: unknown) => v === null || v === undefined ? null : Array.isArray(v) ? v.map((x) => typeof x === 'string' ? rubric(x).title : '').join(', ') : String(v)
      for (const key of Object.keys(next).filter((k) => k !== 'pages') as (keyof MockDoc)[]) {
        const from = show(d[key]), to = show(next[key])
        if (from !== to) event(d.id, 'submission_edited', null, { field: key, from, to })
      }
      Object.assign(d, next)
      return book(d)
    }),
    acceptSubmission: (documentId) => run(() => {
      const d = managedOpen(documentId)
      if (d.acceptedAt) fail('CONFLICT', 'This submission is already accepted.')
      d.acceptedAt = now()
      event(d.id, 'submission_accepted')
      return book(d)
    }),
    assignReviewer: (input) => run((notices) => {
      const d = managedActive(input.documentId)
      if (!d.rubricIds.includes(input.rubricId)) fail('NOT_FOUND', 'This book does not use this rubric.')
      checkPages(d, input.pages)
      checkDay(input.dueAt)
      const a = addAssignment(d, input.rubricId, input.pages, input.dueAt, input.reviewer, input.compensation)
      event(d.id, 'reviewer_assigned', a)
      email(notices)
      return book(d)
    }),
    setDueDate: (assignmentId, dueAt) => run(() => {
      const a = assignmentById(assignmentId), d = managedActive(a.docId)
      currentOrFail(a, [...WORKING, 'submitted'], 'This work is finished.')
      checkDay(dueAt)
      event(d.id, 'due_date_changed', a, { field: 'dueAt', from: a.dueAt, to: dueAt })
      a.dueAt = dueAt
      return book(d)
    }),
    removeReviewer: (assignmentId) => run(() => {
      const a = assignmentById(assignmentId), d = managedActive(a.docId)
      currentOrFail(a, ['awaiting_acceptance', 'not_started'], 'This reviewer has started. Reassign the work instead.')
      end(a, 'removed'); a.progress = null
      event(d.id, 'reviewer_removed', a)
      return book(d)
    }),
    reassign: (assignmentId, input) => run((notices) => {
      const a = assignmentById(assignmentId), d = managedActive(a.docId)
      currentOrFail(a, WORKING, 'Only unfinished work can be reassigned.')
      const b = addAssignment(d, a.rubricId, a.pages, a.dueAt, input.reviewer, input.compensation)
      if (!a.startedAt) a.progress = null
      end(a, 'removed')
      event(d.id, 'reviewer_reassigned', a, { field: 'reviewer', from: a.reviewer.name, to: b.reviewer.name })
      email(notices)
      return book(d)
    }),
    approveReview: (reviewId) => run((notices) => {
      const a = assignmentOfReview(reviewId), d = managedActive(a.docId)
      currentOrFail(a, ['submitted'], 'This review is not waiting for you.')
      a.state = 'released'; a.releasedAt = now()
      event(d.id, 'review_released', a)
      email(notices)
      return book(d)
    }),
    returnReview: (reviewId, note) => run((notices) => {
      const a = assignmentOfReview(reviewId), d = managedActive(a.docId)
      currentOrFail(a, ['submitted'], 'This review is not waiting for you.')
      if (!note.trim()) fail('VALIDATION', 'Write a note for the reviewer.', { field: 'note' })
      a.state = 'returned'; a.submittedAt = null; a.returnCount += 1; a.returnNote = note.trim()
      event(d.id, 'review_returned', a)
      email(notices)
      return book(d)
    }),
    closeCycle: (documentId, opts) => run(() => {
      const d = managedActive(documentId)
      const open = db.assignments.filter((a) => a.docId === d.id && isCurrent(a) && a.state !== 'released')
      const nobody = d.rubricIds.filter((id) => !ofRubric(d, id).some(isCurrent)).length
      if ((open.length || nobody) && !opts?.cancelOpenWork) {
        fail('CONFLICT', 'Some work is not finished.', { openWork: { assignments: open.length, submittedReviews: open.filter((a) => a.state === 'submitted').length } })
      }
      for (const a of open) { end(a, 'cancelled'); event(d.id, 'assignment_cancelled', a) }
      d.closedAt = now()
      event(d.id, 'cycle_closed')
      return book(d)
    }),
    recordTraining: (input) => run(() => {
      me()
      const u = userOf(input.reviewerId)
      if (!u || !u.roles.includes('reviewer')) return fail('NOT_FOUND', 'Reviewer not found.')
      if (!u.institutionId || !canManage(u.institutionId)) fail('FORBIDDEN', 'Only the reviewer\'s own college can record training.')
      const rubricId = input.training.kind === 'rubric' ? rubric(input.training.rubricId).id : null
      const on = input.completedOn
      if (on !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today())) fail('VALIDATION', 'Choose today or an earlier date.', { field: 'completedOn' })
      db.training = db.training.filter((t) => !(t.reviewerId === u.id && t.rubricId === rubricId))
      if (on !== null) db.training.push({ reviewerId: u.id, rubricId, completedOn: on })
      return institutionReviewer(u)
    }),
    logContact: (input) => run(() => {
      if (input.kind === 'availability_asked') {
        const d = managedActive(input.documentId)
        if (!d.rubricIds.includes(input.rubricId)) fail('NOT_FOUND', 'This book does not use this rubric.')
        checkPages(d, input.pages)
        db.asks.push({ docId: d.id, rubricId: input.rubricId, pages: input.pages, dueAt: input.dueAt, askedAt: now() })
        event(d.id, input.kind, { rubricId: input.rubricId })
      } else if (input.kind === 'author_reminded') event(managed(input.documentId).id, input.kind)
      else { const a = assignmentById(input.assignmentId); event(managed(a.docId).id, input.kind, a) }
      return null
    }),

    // ── District only ──
    getDistrictOverview: () => run(overview),
    grantAccess: (input) => run((notices) => {
      const district = myDistrict()
      if (input.institutionId !== null && db.institutions.find((i) => i.id === input.institutionId)?.districtId !== district.id) fail('FORBIDDEN', 'This college is not in your district.')
      const u = db.users.find((x) => same(x.email, input.email)) ?? fail('NOT_FOUND', 'No account uses this email. Ask them to sign up first.', { field: 'email' })
      const districtId = input.institutionId === null ? district.id : null
      if (db.grants.some((g) => g.userId === u.id && !g.revokedAt && g.institutionId === input.institutionId && g.districtId === districtId)) fail('CONFLICT', 'This person already has this access.')
      db.grants.push({ id: nextId('g'), userId: u.id, institutionId: input.institutionId, districtId, grantedAt: now(), grantedById: me().id, revokedAt: null })
      email(notices)
      return overview()
    }),
    revokeAccess: (grantId) => run(() => {
      const district = myDistrict()
      const g = db.grants.find((x) => x.id === grantId && !x.revokedAt) ?? fail('NOT_FOUND', 'Access not found.')
      const districtOf = g.districtId ?? db.institutions.find((i) => i.id === g.institutionId)!.districtId
      if (districtOf !== district.id) fail('FORBIDDEN', 'This access is not in your district.')
      if (g.districtId && db.grants.filter((x) => x.districtId === g.districtId && !x.revokedAt).length === 1) fail('CONFLICT', 'The last district account cannot be removed.')
      if (g.userId === me().id) fail('CONFLICT', 'Ask another district account to remove yours.')
      g.revokedAt = now()
      return overview()
    }),

    // ── Reviewer ──
    listMyAssignments: () => run(() => mine().map(myView)),
    acceptDocument: (documentId) => run(() => {
      const list = myWaiting(documentId)
      for (const a of list) {
        a.state = 'not_started'; a.acceptedAt = now()
        a.progress = { criteriaRated: 0, criteriaTotal: db.rubrics.find((r) => r.id === a.rubricId)!.criteria, commentCount: 0, annotationCount: 0, ratingSpread: { doesNotMeet: 0, exemplifies: 0, exceeds: 0 }, lastActivityAt: null }
        event(documentId, 'assignment_accepted', a)
      }
      return list.map(myView)
    }),
    declineDocument: (documentId, note) => run((notices) => {
      const list = myWaiting(documentId)
      if (!note.trim()) fail('VALIDATION', 'Give a reason.', { field: 'note' })
      for (const a of list) { end(a, 'declined'); a.declineNote = note.trim(); event(documentId, 'assignment_declined', a) }
      email(notices)
      return null
    }),
  }
}
