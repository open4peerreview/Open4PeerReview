// Builds the contract's views (Book, Dashboard, ...) from one snapshot of coordinator data.
// Shared by the sample-data API (mock/) and the real backend, so both return the same shapes
// and derive statuses, tabs and attention the same way. Permissions here only scope the
// snapshot; the database decides what the snapshot may contain.
import { TABS, type AccessGrant, type ApiError, type Assignment, type AssignmentState, type AttentionReason, type Book, type BookRubric, type Contact, type Dashboard, type DistrictOverview, type ErrorCode, type Id, type InstitutionReviewer, type MyAssignment, type Page, type Person, type RubricStatus, type Tab, type TrainingStatus } from './types'
import { CC_LICENSE_LABELS, EXPERT_DOMAIN_LABELS, type ExpertDomain } from '@/types'
import type { ModelAssignment, ModelData, ModelDoc, ModelGrant, ModelUser } from './model'

export const ENDED: AssignmentState[] = ['declined', 'removed', 'cancelled']
export const WORKING: AssignmentState[] = ['awaiting_acceptance', 'not_started', 'in_progress', 'returned']
// Least advanced first. A rubric shows its least advanced reviewer.
export const STATUS_OF: [AssignmentState[], RubricStatus][] = [
  [['awaiting_acceptance', 'not_started'], 'assigned'], [['in_progress', 'returned'], 'under-review'],
  [['submitted'], 'review-submitted'], [['released'], 'feedback-ready'],
]
export const INACTIVE_DAYS = 7

export class Fail extends Error {
  constructor(readonly error: ApiError) { super(error.message) }
}
export const fail = (code: ErrorCode, message: string, more: Partial<ApiError> = {}): never => {
  throw new Fail({ code, message, ...more })
}
export const byName = <T extends { name: string }>(list: T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name))
/** Stored emails have no spaces; typed ones can. */
export const same = (stored: string, typed: string) => stored.toLowerCase() === typed.trim().toLowerCase()
// Stored values are a known key or free text. People see the label.
export const label = (v: string) => EXPERT_DOMAIN_LABELS[v as ExpertDomain] ?? v
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

export interface ViewContext {
  /** Signed-in user id, or null for signed out. */
  userId: Id | null
  now: () => string
}

export function createViews(db: ModelData, { userId, now }: ViewContext) {
  const today = () => now().slice(0, 10)

  // ── Lookups and permissions ──
  const me = (): ModelUser => db.users.find((u) => u.id === userId) ?? fail('NOT_AUTHENTICATED', 'Please sign in.')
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
  const person = (u: ModelUser): Person => ({ id: u.id, name: u.name, email: u.email, institution: inst(u.institutionId) })
  const managed = (docId: Id): ModelDoc => {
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
  const assignmentById = (id: Id): ModelAssignment => db.assignments.find((a) => a.id === id) ?? fail('NOT_FOUND', 'Assignment not found.')
  const assignmentOfReview = (id: Id): ModelAssignment => db.assignments.find((a) => a.reviewId === id) ?? fail('NOT_FOUND', 'Review not found.')
  // ── Views ──
  const trainingOf = (reviewerId: Id | null, rubricId: Id): TrainingStatus => {
    const on = (r: Id | null) => db.training.find((t) => reviewerId !== null && t.reviewerId === reviewerId && t.rubricId === r)?.completedOn ?? null
    return { hubCompletedOn: on(null), rubricCompletedOn: on(rubricId) }
  }
  const rubricsByTitle = () => db.rubrics.map((r) => rubric(r.id)).sort((a, b) => a.title.localeCompare(b.title))
  const institutionReviewer = (u: ModelUser): InstitutionReviewer => ({
    person: person(u), hubCompletedOn: trainingOf(u.id, '').hubCompletedOn,
    rubrics: rubricsByTitle().map((r) => ({ rubric: r, completedOn: trainingOf(u.id, r.id).rubricCompletedOn })),
  })
  const contact = (r: ModelAssignment['reviewer']): Contact => ({ userId: r.userId, name: r.name, email: r.email, institution: inst(r.institutionId) })
  const pagesView = (d: ModelDoc, urls: string[] | null): Page[] | null => urls && urls.map((url) => d.pages.find((p) => p.url === url) ?? { url, title: null })
  const isCurrent = (a: ModelAssignment) => !ENDED.includes(a.state)
  const attentionOf = (a: ModelAssignment, d: ModelDoc): AttentionReason[] => {
    if (d.closedAt || !isCurrent(a)) return []
    const out: AttentionReason[] = []
    const working = WORKING.includes(a.state)
    if (working && a.dueAt && a.dueAt < today()) out.push('overdue')
    const since = a.progress?.lastActivityAt ?? a.assignedAt
    if (working && Date.parse(now()) - Date.parse(since) >= INACTIVE_DAYS * 86_400_000) out.push('inactive')
    if (a.state === 'submitted') out.push('to_screen')
    return out
  }
  const assignmentView = (a: ModelAssignment, d: ModelDoc): Assignment => ({
    assignmentId: a.id, reviewer: contact(a.reviewer), creditInstitution: inst(a.creditId), compensation: a.compensation,
    training: trainingOf(a.reviewer.userId, a.rubricId), state: a.state, pages: pagesView(d, a.pages), dueAt: a.dueAt, attention: attentionOf(a, d),
    timeline: { assignedAt: a.assignedAt, acceptedAt: a.acceptedAt, startedAt: a.startedAt, submittedAt: a.submittedAt, releasedAt: a.releasedAt, endedAt: a.endedAt },
    declineNote: a.declineNote, returnCount: a.returnCount, returnNote: a.state === 'returned' ? a.returnNote : null, progress: a.progress,
    reviewId: a.state === 'submitted' || a.state === 'released' ? a.reviewId : null,
  })
  const ofRubric = (d: ModelDoc, rubricId: Id) => db.assignments.filter((a) => a.docId === d.id && a.rubricId === rubricId)
  const rubricStatus = (d: ModelDoc, current: ModelAssignment[]): RubricStatus => {
    if (current.length === 0) return 'unassigned'
    const status = STATUS_OF.find(([states]) => current.some((a) => states.includes(a.state)))![1]
    return status === 'feedback-ready' && d.published ? 'published' : status
  }
  const bookRubric = (d: ModelDoc, rubricId: Id): BookRubric => {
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
  const tabsOf = (d: ModelDoc, rubrics: BookRubric[]): Tab[] => {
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
  const authorOf = (d: ModelDoc): Contact => {
    const u = userOf(d.authorId)!
    if (d.authorEmail && !same(u.email, d.authorEmail)) return { userId: null, name: d.authors, email: d.authorEmail, institution: null }
    return { userId: u.id, name: u.name, email: u.email, institution: inst(u.institutionId) }
  }
  const book = (d: ModelDoc): Book => {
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
  const grantView = (g: ModelGrant): AccessGrant => ({ grantId: g.id, person: person(userOf(g.userId)!), grantedAt: g.grantedAt, grantedByName: userOf(g.grantedById)?.name ?? null })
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
  const myView = (a: ModelAssignment): MyAssignment => {
    const d = db.docs.find((x) => x.id === a.docId)!
    return {
      assignmentId: a.id, documentId: d.id, rubric: rubric(a.rubricId), pages: pagesView(d, a.pages), dueAt: a.dueAt, state: a.state,
      managingInstitution: inst(d.managingId)!, returnNote: a.state === 'returned' ? a.returnNote : null,
      reviewId: a.state === 'awaiting_acceptance' ? null : a.reviewId,
      canEdit: !d.closedAt && ['not_started', 'in_progress', 'returned'].includes(a.state),
    }
  }
  /** getDashboard: one college, or without one the caller's own or the first they can manage. */
  const dashboard = (institutionId?: Id): Dashboard => {
    const id = requireCollege(institutionId), u = me()
    return {
      me: person(u), access: myGrants().some((g) => g.districtId) ? 'district' : 'coordinator',
      institution: inst(id)!, switchableInstitutions: manageable().map((i) => inst(i.id)!), books: booksOf(id),
      drafts: db.drafts.filter((x) => x.ownerId === u.id).map((x) => ({ id: x.id, title: x.title, platform: x.platform, rubrics: x.rubricIds.map(rubric), savedAt: x.savedAt })),
      reviewers: byName(db.users.filter((x) => x.roles.includes('reviewer') && x.institutionId === id)).map(institutionReviewer),
      rubrics: rubricsByTitle(), allInstitutions: byName(db.institutions).map((i) => inst(i.id)!),
    }
  }
  const mine = () => { const u = me(); return db.assignments.filter((a) => a.reviewer.userId === u.id && isCurrent(a)) }
  const myWaiting = (docId: Id) => {
    const list = mine().filter((a) => a.docId === docId && a.state === 'awaiting_acceptance')
    return list.length ? list : fail('CONFLICT', 'There is nothing to answer here.')
  }

  return {
    me,
    userOf,
    inst,
    myGrants,
    canManage,
    manageable,
    requireCollege,
    myDistrict,
    rubric,
    person,
    managed,
    managedOpen,
    managedActive,
    assignmentById,
    assignmentOfReview,
    trainingOf,
    rubricsByTitle,
    institutionReviewer,
    contact,
    pagesView,
    isCurrent,
    attentionOf,
    assignmentView,
    ofRubric,
    rubricStatus,
    bookRubric,
    tabsOf,
    authorOf,
    book,
    booksOf,
    grantView,
    overview,
    dashboard,
    myView,
    mine,
    myWaiting,
  }
}
