// The rules every CoordinatorApi must follow. Point `setup` at the real backend to check it with the same tests.
import { describe, expect, it } from 'vitest'
import { createMockApi, type MockOptions } from '../../lib/coordinator/mock'
import { createFixtures, MOCK_NOW } from '../../lib/coordinator/mock/fixtures'
import type { ModelData } from '../../lib/coordinator/model'
import type { AssignInput, Assignment, Book, Dashboard, Id, Result, Tab } from '../../lib/coordinator/types'

const setup = (options: MockOptions = {}) => {
  const db: ModelData = createFixtures()
  const as = (userId: string | null, more: MockOptions = {}) => createMockApi({ db, userId, ...options, ...more })
  return { db, as, api: as('jordan') }
}
const ok = async <T>(p: Promise<Result<T>>): Promise<T> => {
  const r = await p
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
  return r.data
}
const err = async (p: Promise<Result<unknown>>) => {
  const r = await p
  if (r.ok) throw new Error('expected an error')
  return r.error
}
const code = async (p: Promise<Result<unknown>>) => (await err(p)).code
const field = async (p: Promise<Result<unknown>>) => { const e = await err(p); return [e.code, e.field] }
const bookIn = (d: Dashboard, id: Id): Book => d.books.find((b) => b.id === id)!
const work = (b: Book, rubricId: Id) => b.rubrics.find((r) => r.rubricId === rubricId)!
const all = (b: Book): Assignment[] => b.rubrics.flatMap((r) => [...r.assignments, ...r.pastAssignments])
const find = (b: Book, id: Id) => all(b).find((a) => a.assignmentId === id)!
const later = '2026-12-20', before = '2026-11-30'
const input = (more: Partial<AssignInput> = {}): AssignInput => ({ documentId: 'doc-active', rubricId: 'r-access', pages: null, dueAt: null, reviewer: { userId: 'ben' }, ...more })
const unpaid = { paidBy: 'unpaid' as const, homeApprovalConfirmed: false }
const home = (homeApprovalConfirmed: boolean) => ({ paidBy: 'home_institution' as const, homeApprovalConfirmed })
const history = async (api: ReturnType<typeof createMockApi>, id: Id) => ok(api.getHistory(id))
const P = (n: number) => `https://example.test/bio/${n}`

describe('access', () => {
  it('rejects signed-out people', async () => {
    const { as } = setup()
    for (const p of [as(null).getDashboard(), as(null).getHistory('x'), as(null).recordTraining({ reviewerId: 'x', training: { kind: 'hub' }, completedOn: null }), as(null).getDistrictOverview(), as(null).listMyAssignments(), as(null).approveReview('review-as-submitted'),
      as(null).registerSubmission('doc-new', { authorEmail: 'a@b.co', institutionId: 'college-a' }), as(null).acceptDocument('doc-invited'),
      as(null).recordTraining({ reviewerId: 'ana', training: { kind: 'hub' }, completedOn: null })]) expect(await code(p)).toBe('NOT_AUTHENTICATED')
  })
  it('comes from a grant, never from the profile', async () => {
    const { as, db } = setup()
    db.users.find((u) => u.id === 'nora')!.roles.push('coordinator')
    expect(await code(as('nora').getDashboard())).toBe('FORBIDDEN')
    db.users.find((u) => u.id === 'jordan')!.institutionId = 'college-b'
    expect((await ok(as('jordan').getDashboard())).institution.id).toBe('college-a')
  })
  it("blocks every read and write on another college's book, and changes nothing", async () => {
    const { as, db } = setup()
    const before = JSON.stringify(db)
    for (const who of ['riley', 'casey', 'ana']) {
      const r = as(who)
      const calls = [
        r.getDashboard('college-a'), r.getHistory('doc-active'), r.searchReviewers({ documentId: 'doc-active', rubricId: 'r-access' }), r.listHomeReviewerWork('college-a'),
        r.registerSubmission('doc-invited', { authorEmail: 'a@b.co', institutionId: who === 'riley' ? 'college-x' : 'college-b' }),
        r.updateSubmission('doc-active', { title: 'X' }), r.acceptSubmission('doc-new'), r.assignReviewer(input()), r.setDueDate('as-cross', null),
        r.removeReviewer('as-notstarted'), r.reassign('as-overdue', { reviewer: { userId: 'nora' } }), r.approveReview('review-as-submitted'),
        r.returnReview('review-as-submitted', 'x'), r.closeCycle('doc-ready'), r.recordTraining({ reviewerId: 'nora', training: { kind: 'hub' }, completedOn: null }),
        r.logContact({ kind: 'reminder_sent', assignmentId: 'as-overdue' }), r.logContact({ kind: 'author_reminded', documentId: 'doc-active' }),
        r.logContact({ kind: 'availability_asked', documentId: 'doc-active', rubricId: 'r-access', pages: null, dueAt: null }),
        r.getDistrictOverview(), r.grantAccess({ email: 'nora@example.test', institutionId: 'college-a' }), r.revokeAccess('g-jordan'),
      ]
      for (const [i, c] of calls.entries()) expect([who, i, await code(c)]).toEqual([who, i, 'FORBIDDEN'])
    }
    expect(JSON.stringify(db)).toBe(before)
  })
  it('ends at once when revoked', async () => {
    const { as } = setup()
    await ok(as('dana').revokeAccess('g-jordan'))
    expect(await code(as('jordan').getDashboard())).toBe('FORBIDDEN')
    expect(await code(as('jordan').approveReview('review-as-submitted'))).toBe('FORBIDDEN')
  })
  it('returns copies, so a screen cannot change stored data', async () => {
    const { api } = setup()
    const d = await ok(api.getDashboard())
    bookIn(d, 'doc-active').title = 'changed'
    expect(bookIn(await ok(api.getDashboard()), 'doc-active').title).toBe('Open Biology')
  })
  it('says not found for things that do not exist', async () => {
    const { api, as } = setup()
    for (const p of [api.getHistory('x'), api.updateSubmission('x', {}), api.acceptSubmission('x'), api.setDueDate('x', null), api.removeReviewer('x'), api.approveReview('x'),
      api.returnReview('x', 'n'), api.closeCycle('x'), api.registerSubmission('x', { authorEmail: 'a@b.co', institutionId: 'college-a' }), api.assignReviewer(input({ rubricId: 'x' })),
      api.assignReviewer(input({ reviewer: { userId: 'x' } })), api.searchReviewers({ documentId: 'doc-active', rubricId: 'x' }), api.recordTraining({ reviewerId: 'x', training: { kind: 'hub' }, completedOn: null }),
      api.recordTraining({ reviewerId: 'ana', training: { kind: 'rubric', rubricId: 'x' }, completedOn: null }), api.recordTraining({ reviewerId: 'jordan', training: { kind: 'hub' }, completedOn: null }),
      api.logContact({ kind: 'availability_asked', documentId: 'doc-active', rubricId: 'x', pages: null, dueAt: null }), as('dana').revokeAccess('x'), api.updateSubmission('doc-new', { rubricIds: ['x'] }),
    ]) expect(await code(p)).toBe('NOT_FOUND')
    expect(await code(api.assignReviewer(input({ documentId: 'doc-ready', rubricId: 'r-copy' })))).toBe('NOT_FOUND')
  })
})

describe('dashboard (ST-2, ST-8, ST-9)', () => {
  it('shows one college, newest first, with the form choices', async () => {
    const { api } = setup()
    const d = await ok(api.getDashboard())
    expect(d.access).toBe('coordinator')
    expect(d.me).toMatchObject({ id: 'jordan', email: 'jordan@example.test', institution: { id: 'college-a' } })
    expect(d.institution).toEqual({ id: 'college-a', name: 'College A' })
    expect(d.switchableInstitutions.map((i) => i.id)).toEqual(['college-a'])
    expect(d.books.map((b) => b.id)).toEqual(['doc-new', 'doc-active', 'doc-invited', 'doc-ready', 'doc-closed'])
    expect(d.rubrics.map((r) => r.title)).toEqual(['Accessibility', 'Copyright Review', 'Disciplinary Appropriateness'])
    expect(d.allInstitutions.map((i) => i.name)).toEqual(['College A', 'College B', 'College X', 'District Office'])
    expect(d.reviewers.map((r) => r.person.id)).toEqual(['ana', 'ben', 'patel', 'nora'])
  })
  it('lists only my own drafts', async () => {
    const { api, as } = setup()
    expect((await ok(api.getDashboard())).drafts).toEqual([{ id: 'draft-1', title: 'College Algebra', platform: 'OpenStax', rubrics: [{ id: 'r-access', title: 'Accessibility' }], savedAt: '2026-11-29T15:00:00.000Z' }])
    expect((await ok(as('dana').getDashboard('college-a'))).drafts).toEqual([])
  })
  it('puts a book in every tab where it belongs', async () => {
    const { api } = setup()
    const d = await ok(api.getDashboard())
    const tabs = Object.fromEntries(d.books.map((b) => [b.id, b.tabs]))
    expect(tabs).toEqual({
      'doc-new': ['need-assignment'], 'doc-active': ['under-review', 'need-approval'], 'doc-invited': ['under-review'],
      'doc-ready': ['approved'], 'doc-closed': ['closed'],
    } satisfies Record<string, Tab[]>)
  })
  it('keeps an accepted book without reviewers under Need Assignment', async () => {
    const { api } = setup()
    const b = await ok(api.acceptSubmission('doc-new'))
    expect([b.tabs, b.attention]).toEqual([['need-assignment'], ['unassigned']])
  })
  it('keeps a partly staffed book in two tabs, and out of Approved', async () => {
    const { api, db } = setup()
    const b1 = await ok(api.updateSubmission('doc-ready', { rubricIds: ['r-access', 'r-copy'] }))
    expect([b1.tabs, b1.attention]).toEqual([['need-assignment'], ['unassigned']])
    const b2 = await ok(api.assignReviewer(input({ documentId: 'doc-ready', rubricId: 'r-copy' })))
    expect(b2.tabs).toEqual(['under-review'])
    db.assignments.find((a) => a.rubricId === 'r-copy' && a.docId === 'doc-ready')!.state = 'submitted'
    expect(bookIn(await ok(api.getDashboard()), 'doc-ready').tabs).toEqual(['need-approval'])
  })
  it.each([
    ['awaiting_acceptance', 'assigned'], ['not_started', 'assigned'], ['in_progress', 'under-review'], ['returned', 'under-review'],
    ['submitted', 'review-submitted'], ['released', 'feedback-ready'], ['declined', 'unassigned'], ['removed', 'unassigned'], ['cancelled', 'unassigned'],
  ] as const)('shows %s as %s', async (state, status) => {
    const { api, db } = setup()
    db.assignments.find((a) => a.id === 'as-ready')!.state = state
    db.assignments.find((a) => a.id === 'as-ready')!.endedAt = MOCK_NOW
    expect(work(bookIn(await ok(api.getDashboard()), 'doc-ready'), 'r-access').status).toBe(status)
  })
  it('shows published only when released and published', async () => {
    const { api, db } = setup()
    for (const d of db.docs) d.published = true
    const d = await ok(api.getDashboard())
    expect(work(bookIn(d, 'doc-ready'), 'r-access').status).toBe('published')
    expect(work(bookIn(d, 'doc-active'), 'r-copy').status).toBe('under-review')
  })
  it('shows the least advanced reviewer, and flags the finished one at once', async () => {
    const { api } = setup()
    const b = bookIn(await ok(api.getDashboard()), 'doc-active'), r = work(b, 'r-access')
    expect(r.status).toBe('under-review')
    expect(r.assignments.map((a) => [a.assignmentId, a.state, a.attention])).toEqual([['as-submitted', 'submitted', ['to_screen']], ['as-cross', 'in_progress', []]])
    expect(b.attention.sort()).toEqual(['inactive', 'overdue', 'to_screen'])
  })
  it('marks overdue from the day after the due date, only while work is open', async () => {
    const { api, db } = setup()
    const a = db.assignments.find((x) => x.id === 'as-cross')!
    const att = async () => find(bookIn(await ok(api.getDashboard()), 'doc-active'), 'as-cross').attention
    a.dueAt = '2026-12-01'; expect(await att()).toEqual([])
    a.dueAt = before; expect(await att()).toEqual(['overdue'])
    a.dueAt = null; expect(await att()).toEqual([])
    a.dueAt = before
    for (const s of ['awaiting_acceptance', 'not_started', 'returned'] as const) { a.state = s; expect(await att()).toEqual(['overdue']) }
    for (const s of ['submitted', 'released'] as const) { a.state = s; expect(await att()).not.toContain('overdue') }
  })
  it('marks inactive after 7 full days without activity', async () => {
    const { api, db } = setup()
    const a = db.assignments.find((x) => x.id === 'as-cross')!
    const att = async (iso: string) => { a.progress!.lastActivityAt = iso; return find(bookIn(await ok(api.getDashboard()), 'doc-active'), 'as-cross').attention }
    expect(await att('2026-11-24T15:00:01.000Z')).toEqual([])
    expect(await att('2026-11-24T15:00:00.000Z')).toEqual(['inactive'])
    a.progress = null; a.assignedAt = '2026-11-20T00:00:00.000Z'
    expect(find(bookIn(await ok(api.getDashboard()), 'doc-active'), 'as-cross').attention).toEqual(['inactive'])
    a.state = 'released'
    expect(find(bookIn(await ok(api.getDashboard()), 'doc-active'), 'as-cross').attention).toEqual([])
  })
  it('asks nothing about closed books or ended work', async () => {
    const { api, db } = setup()
    db.assignments.find((a) => a.id === 'as-cancelled')!.dueAt = before
    db.assignments.find((a) => a.id === 'as-closed')!.state = 'submitted'
    const d = await ok(api.getDashboard())
    expect(bookIn(d, 'doc-closed').attention).toEqual([])
    for (const a of all(bookIn(d, 'doc-closed'))) expect(a.attention).toEqual([])
    db.docs.find((x) => x.id === 'doc-closed')!.acceptedAt = null
    expect(bookIn(await ok(api.getDashboard()), 'doc-closed').attention).toEqual([])
    db.docs.find((x) => x.id === 'doc-active')!.closedAt = MOCK_NOW
    expect(find(bookIn(await ok(api.getDashboard()), 'doc-active'), 'as-overdue').attention).toEqual([])
  })
  it('uses display text, never stored keys', async () => {
    const { api } = setup()
    const d = await ok(api.getDashboard())
    expect(bookIn(d, 'doc-active')).toMatchObject({ discipline: 'Biology / Life Sciences', ccLicense: 'CC BY', platform: 'OpenStax', publicReview: false, fileType: 'html' })
    await ok(api.updateSubmission('doc-active', { subjectMatter: 'Beekeeping' }))
    expect(bookIn(await ok(api.getDashboard()), 'doc-active').discipline).toBe('Beekeeping')
    expect(bookIn(d, 'doc-ready').publicReview).toBe(true)
  })
  it('lists pages that nobody covers, and warns about nothing when nobody is assigned', async () => {
    const { api } = setup()
    const r = work(bookIn(await ok(api.getDashboard()), 'doc-active'), 'r-disc')
    expect(r.uncoveredPages).toEqual([{ url: P(3), title: null }])
    expect(work(bookIn(await ok(api.getDashboard()), 'doc-active'), 'r-copy').uncoveredPages).toEqual([])
    const b = await ok(api.assignReviewer(input({ rubricId: 'r-disc', pages: [P(3)] })))
    expect(work(b, 'r-disc').uncoveredPages).toEqual([])
    const n = await ok(api.removeReviewer('as-notstarted'))
    expect(work(n, 'r-disc').uncoveredPages.map((p) => p.url)).toEqual([P(1), P(2)])
    await ok(api.updateSubmission('doc-active', {}))
    const { api: other, db } = setup()
    db.assignments = db.assignments.filter((a) => a.rubricId !== 'r-disc')
    expect(work(bookIn(await ok(other.getDashboard()), 'doc-active'), 'r-disc').uncoveredPages).toEqual([])
  })
  it('shows progress numbers after acceptance, also for locked drafts, and opens only finished reviews', async () => {
    const { api } = setup()
    const d = await ok(api.getDashboard())
    const b = bookIn(d, 'doc-active'), i = bookIn(d, 'doc-invited')
    expect(find(b, 'as-submitted').progress).toEqual({ criteriaRated: 8, criteriaTotal: 8, commentCount: 8, annotationCount: 4, ratingSpread: { doesNotMeet: 1, exemplifies: 6, exceeds: 4 }, lastActivityAt: '2026-11-28T15:00:00.000Z' })
    expect(find(i, 'as-removed').progress).not.toBeNull()
    expect(find(i, 'as-waiting').progress).toBeNull()
    expect(find(b, 'as-submitted').reviewId).toBe('review-as-submitted')
    for (const id of ['as-cross', 'as-overdue', 'as-notstarted', 'as-declined']) expect([id, find(b, id).reviewId]).toEqual([id, null])
    for (const id of ['as-returned', 'as-removed', 'as-waiting']) expect([id, find(i, id).reviewId]).toEqual([id, null])
    expect(find(bookIn(d, 'doc-ready'), 'as-ready').reviewId).toBe('review-as-ready')
  })
  it('never contains review text', async () => {
    const { api } = setup()
    expect(JSON.stringify(await ok(api.getDashboard()))).not.toMatch(/"(body|overallComment|notes|criteria|annotations)"/)
  })
  it('shows every fact about an assignment', async () => {
    const { api, db } = setup()
    const d = await ok(api.getDashboard())
    expect(find(bookIn(d, 'doc-active'), 'as-cross')).toMatchObject({
      reviewer: { userId: 'sam', name: 'Sam Diaz', email: 'sam@example.test', institution: { id: 'college-b' } }, creditInstitution: { id: 'college-b', name: 'College B' },
      compensation: { paidBy: 'home_institution', homeApproval: { confirmedByName: 'Jordan Lee' } }, training: { hubCompletedOn: '2026-10-01', rubricCompletedOn: null },
      timeline: { assignedAt: '2026-11-19T15:00:00.000Z', acceptedAt: '2026-11-20T15:00:00.000Z', startedAt: '2026-11-21T15:00:00.000Z', submittedAt: null, releasedAt: null, endedAt: null }, dueAt: '2026-12-11', pages: null, returnCount: 0, returnNote: null })
    expect(find(bookIn(d, 'doc-active'), 'as-declined')).toMatchObject({ state: 'declined', declineNote: 'On leave this month.', pages: [{ url: P(1), title: null }] })
    expect(find(bookIn(d, 'doc-invited'), 'as-returned')).toMatchObject({ returnCount: 1, returnNote: 'Criterion 3 has no comment.' })
    db.assignments.find((a) => a.id === 'as-returned')!.state = 'submitted'
    expect(find(bookIn(await ok(api.getDashboard()), 'doc-invited'), 'as-returned')).toMatchObject({ returnCount: 1, returnNote: null })
    expect(find(bookIn(d, 'doc-invited'), 'as-invited').reviewer).toEqual({ userId: null, name: 'Morgan Yu', email: 'morgan.yu@example.test', institution: null })
  })
  it('orders ended assignments newest first', async () => {
    const { api, db } = setup()
    const a = db.assignments.find((x) => x.id === 'as-removed')!
    db.assignments.push({ ...a, id: 'older', endedAt: '2026-11-01T00:00:00.000Z' }, { ...a, id: 'newest', endedAt: '2026-11-30T00:00:00.000Z' })
    expect(work(bookIn(await ok(api.getDashboard()), 'doc-invited'), 'r-access').pastAssignments.map((x) => x.assignmentId)).toEqual(['newest', 'as-removed', 'older'])
  })
})

describe('submit and check (ST-1, ST-2)', () => {
  // SubmissionModal saves the book; registerSubmission then adds the author email and the college.
  const submitted = (db: ModelData, by: string, managing = 'college-a') => { db.docs.push({ ...db.docs.find((d) => d.id === 'doc-new')!, id: 'doc-s', title: 'New book', submittedById: by, authorId: by, managingId: managing, authors: 'Alex Moore' }); return 'doc-s' }
  it('names an author who has no account, and shows they have not joined', async () => {
    const { api, db } = setup()
    const b = await ok(api.registerSubmission(submitted(db, 'jordan'), { authorEmail: ' Alex@Example.test ', institutionId: 'college-a' }))
    expect(b.author).toEqual({ userId: null, name: 'Alex Moore', email: 'alex@example.test', institution: null })
    expect(b.submittedBy?.id).toBe('jordan')
    expect((await history(api, 'doc-s')).map((e) => e.type)).toContain('author_set')
  })
  it('links an author who already has an account', async () => {
    const { api, db } = setup()
    const b = await ok(api.registerSubmission(submitted(db, 'jordan'), { authorEmail: 'PATEL@example.test', institutionId: 'college-a' }))
    expect([b.author.userId, b.submittedBy?.id]).toEqual(['patel', 'jordan'])
  })
  it('treats the book like any other: it still has to be accepted', async () => {
    const { api, db } = setup()
    const b = await ok(api.registerSubmission(submitted(db, 'jordan'), { authorEmail: 'alex@example.test', institutionId: 'college-a' }))
    expect([b.acceptedAt, b.tabs, b.attention]).toEqual([null, ['need-assignment'], ['to_accept']])
  })
  it('shows no submitter when the author submitted it', async () => {
    const { api } = setup()
    const d = await ok(api.getDashboard())
    expect(bookIn(d, 'doc-new')).toMatchObject({ submittedBy: null, author: { userId: 'patel', email: 'patel@example.test' } })
    expect(bookIn(d, 'doc-invited')).toMatchObject({ submittedBy: { id: 'jordan' }, author: { userId: null, name: 'Alex Moore' } })
  })
  it('lets a district account submit into the college it is viewing', async () => {
    const { as, db } = setup()
    const b = await ok(as('dana').registerSubmission(submitted(db, 'dana', 'office'), { authorEmail: 'alex@example.test', institutionId: 'college-b' }))
    expect(bookIn(await ok(as('casey').getDashboard()), b.id).title).toBe('New book')
  })
  it('is for the submitter; the managing college can only correct it', async () => {
    const { as, api, db } = setup()
    const id = submitted(db, 'patel'), go = (who: string, email = 'x@y.zz', college = 'college-a') => as(who).registerSubmission(id, { authorEmail: email, institutionId: college })
    expect(await code(go('jordan'))).toBe('FORBIDDEN')
    expect(await code(go('patel'))).toBe('FORBIDDEN')
    expect((await ok(api.registerSubmission('doc-invited', { authorEmail: 'fixed@example.test', institutionId: 'college-a' }))).author.email).toBe('fixed@example.test')
    expect((await ok(as('dana').registerSubmission('doc-invited', { authorEmail: 'fixed2@example.test', institutionId: 'college-a' }))).author.email).toBe('fixed2@example.test')
    expect(await code(as('casey').registerSubmission('doc-invited', { authorEmail: 'z@y.zz', institutionId: 'college-b' }))).toBe('FORBIDDEN')
    expect(await code(api.registerSubmission('doc-invited', { authorEmail: 'z@y.zz', institutionId: 'college-b' }))).toBe('FORBIDDEN')
    // A submitter who has since left the college cannot take the book along.
    Object.assign(db.docs.find((d) => d.id === 'doc-invited')!, { submittedById: 'casey', authorId: 'casey' })
    expect(await code(as('casey').registerSubmission('doc-invited', { authorEmail: 'z@y.zz', institutionId: 'college-b' }))).toBe('FORBIDDEN')
  })
  it('refuses a bad email, a joined author, a moved book, a closed cycle and a reviewer of the book', async () => {
    const { api, as, db } = setup()
    for (const e of ['', 'x', 'x@y', 'a b@c.de', '@c.de']) expect(await field(api.registerSubmission('doc-invited', { authorEmail: e, institutionId: 'college-a' }))).toEqual(['VALIDATION', 'authorEmail'])
    expect(await code(as('dana').registerSubmission('doc-invited', { authorEmail: 'z@y.zz', institutionId: 'college-b' }))).toBe('CONFLICT')
    expect(await code(api.registerSubmission('doc-invited', { authorEmail: 'ANA@example.test', institutionId: 'college-a' }))).toBe('CONFLICT')
    await ok(api.registerSubmission('doc-invited', { authorEmail: 'sam@example.test', institutionId: 'college-a' })) // removed earlier, so not a current reviewer
    expect(await code(api.registerSubmission('doc-invited', { authorEmail: 'z@y.zz', institutionId: 'college-a' }))).toBe('CONFLICT')
    const d = db.docs.find((x) => x.id === 'doc-invited')!; d.authorId = 'jordan'; d.authorEmail = 'q@y.zz'; d.closedAt = MOCK_NOW
    expect(await code(api.registerSubmission('doc-invited', { authorEmail: 'z@y.zz', institutionId: 'college-a' }))).toBe('CONFLICT')
  })
  it('does not move a book once its submitter named themselves', async () => {
    const { api, db } = setup()
    const id = submitted(db, 'jordan')
    await ok(api.registerSubmission(id, { authorEmail: 'jordan@example.test', institutionId: 'college-a' }))
    expect(await code(api.registerSubmission(id, { authorEmail: 'z@y.zz', institutionId: 'college-a' }))).toBe('CONFLICT')
  })
  it('logs each changed field with the old and new value', async () => {
    const { api } = setup()
    await ok(api.updateSubmission('doc-new', { title: ' Statistics ', license: 'cc_by_sa', rubricIds: ['r-access'], authors: 'P. Patel', subjectMatter: 'biology', thirdPartyDisclosure: 'Photos' }))
    const edits = (await history(api, 'doc-new')).filter((e) => e.type === 'submission_edited').map((e) => [e.change!.field, e.change!.from, e.change!.to, e.actorName])
    expect(edits.sort()).toEqual([
      ['authors', 'Dr. Patel', 'P. Patel', 'Jordan Lee'], ['disclosure', null, 'Photos', 'Jordan Lee'], ['license', 'cc_by', 'cc_by_sa', 'Jordan Lee'],
      ['rubricIds', 'Accessibility, Copyright Review', 'Accessibility', 'Jordan Lee'], ['subjectMatter', 'mathematics', 'biology', 'Jordan Lee'], ['title', 'Intro to Statistics', 'Statistics', 'Jordan Lee']])
  })
  it('logs nothing when nothing changed', async () => {
    const { api } = setup()
    await ok(api.updateSubmission('doc-active', { title: 'Open Biology', sourceUrl: P(1), rubricIds: ['r-access', 'r-copy', 'r-disc'], thirdPartyDisclosure: null }))
    expect((await history(api, 'doc-active')).filter((e) => e.type === 'submission_edited')).toEqual([])
  })
  it('refuses empty or wrong values and saves nothing', async () => {
    const { api, db } = setup()
    const before = JSON.stringify(db)
    expect(await field(api.updateSubmission('doc-new', { title: ' ' }))).toEqual(['VALIDATION', 'title'])
    expect(await field(api.updateSubmission('doc-new', { authors: '' }))).toEqual(['VALIDATION', 'authors'])
    expect(await field(api.updateSubmission('doc-new', { subjectMatter: ' ' }))).toEqual(['VALIDATION', 'subjectMatter'])
    expect(await field(api.updateSubmission('doc-new', { license: 'mit' as never }))).toEqual(['VALIDATION', 'license'])
    expect(await field(api.updateSubmission('doc-new', { title: 'X', rubricIds: [] }))).toEqual(['VALIDATION', 'rubricIds'])
    expect(await field(api.updateSubmission('doc-new', { sourceUrl: 'https://example.test/x' }))).toEqual(['VALIDATION', 'sourceUrl'])
    expect(JSON.stringify(db)).toBe(before)
  })
  it('changes the link only before acceptance, and drops the old pages', async () => {
    const { api, db } = setup()
    expect(await code(api.updateSubmission('doc-active', { sourceUrl: 'https://example.test/new' }))).toBe('CONFLICT')
    db.docs.find((d) => d.id === 'doc-active')!.acceptedAt = null
    for (const bad of ['http://example.test', 'x https://a.b', 'https://']) expect(await field(api.updateSubmission('doc-active', { sourceUrl: bad }))).toEqual(['VALIDATION', 'sourceUrl'])
    expect((await ok(api.updateSubmission('doc-active', { sourceUrl: 'https://example.test/new' }))).pages).toEqual([])
  })
  it('adds but never removes rubrics after acceptance', async () => {
    const { api } = setup()
    expect(await code(api.updateSubmission('doc-active', { rubricIds: ['r-access'] }))).toBe('CONFLICT')
    const b = await ok(api.updateSubmission('doc-ready', { rubricIds: ['r-copy', 'r-access', 'r-copy'] }))
    expect(b.rubrics.map((r) => [r.rubricId, r.status])).toEqual([['r-access', 'feedback-ready'], ['r-copy', 'unassigned']])
  })
  it('accepts once', async () => {
    const { api } = setup()
    expect((await ok(api.acceptSubmission('doc-new'))).acceptedAt).toBe(MOCK_NOW)
    expect(await code(api.acceptSubmission('doc-new'))).toBe('CONFLICT')
    expect((await history(api, 'doc-new')).map((e) => e.type)).toEqual(['submission_accepted', 'submission_received'])
  })
  it('does no work before acceptance or after close', async () => {
    const { api, db } = setup()
    db.assignments.push({ ...db.assignments.find((a) => a.id === 'as-waiting')!, id: 'early', docId: 'doc-new', reviewId: 'r-early' })
    for (const p of [api.assignReviewer(input({ documentId: 'doc-new' })), api.setDueDate('early', null), api.removeReviewer('early'), api.reassign('early', { reviewer: { userId: 'ben' } }), api.approveReview('r-early'), api.returnReview('r-early', 'x'), api.closeCycle('doc-new'),
      api.logContact({ kind: 'availability_asked', documentId: 'doc-new', rubricId: 'r-access', pages: null, dueAt: null })]) expect((await err(p)).message).toBe('Accept the submission first.')
    db.assignments.push({ ...db.assignments.find((a) => a.id === 'as-submitted')!, id: 'late', docId: 'doc-closed', reviewId: 'r-late' })
    for (const p of [api.updateSubmission('doc-closed', { title: 'X' }), api.acceptSubmission('doc-closed'), api.assignReviewer(input({ documentId: 'doc-closed' })), api.setDueDate('late', null), api.removeReviewer('late'),
      api.reassign('late', { reviewer: { userId: 'ben' } }), api.approveReview('r-late'), api.returnReview('r-late', 'x'), api.closeCycle('doc-closed'), api.logContact({ kind: 'availability_asked', documentId: 'doc-closed', rubricId: 'r-access', pages: null, dueAt: null })]) expect((await err(p)).message).toBe('This cycle is closed.')
  })
})

describe('find and ask (ST-4, ST-5)', () => {
  const q = { documentId: 'doc-active', rubricId: 'r-access' }
  const names = async (api: ReturnType<typeof createMockApi>, more = {}) => (await ok(api.searchReviewers({ ...q, ...more }))).map((c) => c.person.id)
  it('lists every reviewer at every college except the author, own college first', async () => {
    const { api, db } = setup()
    expect(await names(api)).toEqual(['ana', 'ben', 'nora', 'kim', 'lee', 'sam'])
    db.docs.find((d) => d.id === 'doc-active')!.authorEmail = 'SAM@example.test'
    expect(await names(api)).not.toContain('sam')
    expect(await names(api)).toContain('patel')
  })
  it('shows the facts needed to choose', async () => {
    const { api } = setup()
    const list = await ok(api.searchReviewers(q))
    expect(list.find((c) => c.person.id === 'ana')).toEqual({
      person: { id: 'ana', name: 'Ana Ruiz', email: 'ana@example.test', institution: { id: 'college-a', name: 'College A' } }, reviewerType: 'academic_peer', primaryDiscipline: 'Biology / Life Sciences', expertiseTags: ['Biology / Life Sciences'],
      rubricSpecializations: [{ id: 'r-access', title: 'Accessibility' }], completedByRubric: [{ rubric: { id: 'r-access', title: 'Accessibility' }, count: 1 }], activeCount: 3, nextDueAt: '2026-12-06',
      training: { hubCompletedOn: '2026-09-15', rubricCompletedOn: '2026-09-20' }, isOwnInstitution: true, alreadyOnRubric: true })
    expect(list.find((c) => c.person.id === 'lee')).toMatchObject({ person: { institution: null }, isOwnInstitution: false, alreadyOnRubric: false, activeCount: 0, nextDueAt: null, completedByRubric: [] })
    expect(list.find((c) => c.person.id === 'kim')!.reviewerType).toBe('industry_expert')
  })
  it('counts returned work as active, and never says which work', async () => {
    const { api } = setup()
    const ben = (await ok(api.searchReviewers(q))).find((c) => c.person.id === 'ben')!
    expect([ben.activeCount, ben.nextDueAt]).toEqual([2, '2026-11-29'])
    expect(JSON.stringify(ben)).not.toMatch(/return|doc-|World History|Open Biology/i)
  })
  it('counts released reviews only, per rubric', async () => {
    const { api, db } = setup()
    const sam = async () => (await ok(api.searchReviewers(q))).find((c) => c.person.id === 'sam')!
    expect((await sam()).completedByRubric).toEqual([{ rubric: { id: 'r-access', title: 'Accessibility' }, count: 1 }])
    db.assignments.find((a) => a.id === 'as-closed')!.rubricId = 'r-copy'
    expect((await sam()).completedByRubric).toEqual([{ rubric: { id: 'r-copy', title: 'Copyright Review' }, count: 1 }])
  })
  it('filters by text, discipline, specialization and college', async () => {
    const { api } = setup()
    expect(await names(api, { text: ' OKORO ' })).toEqual(['ben'])
    expect(await names(api, { text: 'kim@example' })).toEqual(['kim'])
    expect(await names(api, { text: 'ecolo' })).toEqual(['sam'])
    expect(await names(api, { text: 'hist' })).toEqual(['ben'])
    expect(await names(api, { discipline: 'Biology / Life Sciences' })).toEqual(['ana', 'sam'])
    expect(await names(api, { discipline: 'Ecology' })).toEqual(['sam'])
    expect(await names(api, { specializationId: 'r-access' })).toEqual(['ana'])
    expect(await names(api, { institutionId: 'college-b' })).toEqual(['kim', 'sam'])
    expect(await names(api, { text: 'zzz' })).toEqual([])
  })
  it('remembers what was asked, so Assign can be prefilled', async () => {
    const { api } = setup()
    expect(work(bookIn(await ok(api.getDashboard()), 'doc-invited'), 'r-copy').lastAsk).toEqual({ pages: null, dueAt: '2026-12-15', askedAt: '2026-11-29T15:00:00.000Z' })
    await ok(api.logContact({ kind: 'availability_asked', documentId: 'doc-active', rubricId: 'r-disc', pages: [P(3)], dueAt: later }))
    await ok(api.logContact({ kind: 'availability_asked', documentId: 'doc-active', rubricId: 'r-disc', pages: [P(2)], dueAt: null }))
    const b = bookIn(await ok(api.getDashboard()), 'doc-active')
    expect(work(b, 'r-disc').lastAsk).toEqual({ pages: [P(2)], dueAt: null, askedAt: MOCK_NOW })
    expect(work(b, 'r-copy').lastAsk).toBeNull()
    expect(await code(api.logContact({ kind: 'availability_asked', documentId: 'doc-ready', rubricId: 'r-disc', pages: null, dueAt: null }))).toBe('NOT_FOUND')
    expect(await field(api.logContact({ kind: 'availability_asked', documentId: 'doc-active', rubricId: 'r-disc', pages: ['x'], dueAt: null }))).toEqual(['VALIDATION', 'pages'])
  })
  it('logs each kind of contact about the right person', async () => {
    const { api } = setup()
    expect(await ok(api.logContact({ kind: 'check_in_sent', assignmentId: 'as-cross' }))).toBeNull()
    await ok(api.logContact({ kind: 'reminder_sent', assignmentId: 'as-overdue' }))
    await ok(api.logContact({ kind: 'author_reminded', documentId: 'doc-active' }))
    await ok(api.logContact({ kind: 'availability_asked', documentId: 'doc-active', rubricId: 'r-disc', pages: null, dueAt: null }))
    expect((await history(api, 'doc-active')).slice(0, 4).map((e) => [e.type, e.rubric?.id ?? null, e.reviewerName])).toEqual([
      ['availability_asked', 'r-disc', null], ['author_reminded', null, null], ['reminder_sent', 'r-copy', 'Ben Okoro'], ['check_in_sent', 'r-access', 'Sam Diaz']])
    await ok(api.logContact({ kind: 'author_reminded', documentId: 'doc-closed' }))
  })
})

describe('assign (ST-3, ST-6, ST-17)', () => {
  it('assigns pages and a date, several reviewers per rubric, without touching the others', async () => {
    const { api, db } = setup()
    const others = JSON.stringify(db.assignments)
    const b = await ok(api.assignReviewer(input({ pages: [P(2), P(1)], dueAt: later })))
    const a = work(b, 'r-access').assignments.at(-1)!
    expect(work(b, 'r-access').assignments).toHaveLength(3)
    expect(a).toMatchObject({ state: 'awaiting_acceptance', pages: [{ url: P(2) }, { url: P(1) }], dueAt: later, progress: null, reviewId: null, compensation: null, returnCount: 0, declineNote: null, returnNote: null,
      creditInstitution: { id: 'college-a' }, timeline: { assignedAt: MOCK_NOW, acceptedAt: null, startedAt: null, submittedAt: null, releasedAt: null, endedAt: null } })
    expect(JSON.stringify(db.assignments.slice(0, -1))).toBe(others)
    expect((await history(api, 'doc-active'))[0]).toMatchObject({ type: 'reviewer_assigned', rubric: { id: 'r-access' }, reviewerName: 'Ben Okoro', actorName: 'Jordan Lee', change: null })
  })
  it('one reviewer can have several rubrics of one book', async () => {
    const { api } = setup()
    const b = await ok(api.assignReviewer(input({ rubricId: 'r-copy', reviewer: { userId: 'ana' } })))
    expect(work(b, 'r-copy').assignments.map((a) => a.reviewer.userId)).toEqual(['ben', 'ana'])
  })
  it('checks pages and dates', async () => {
    const { api, db } = setup()
    const n = db.assignments.length
    for (const pages of [[], ['x'], [P(1), 'x']]) expect(await field(api.assignReviewer(input({ pages })))).toEqual(['VALIDATION', 'pages'])
    expect((await err(api.assignReviewer(input({ documentId: 'doc-ready', pages: [P(1)] })))).message).toBe('Pages cannot be chosen for this book.')
    for (const dueAt of [before, '12/20/2026', '2026-12-20T00:00:00Z', '']) expect(await field(api.assignReviewer(input({ dueAt })))).toEqual(['VALIDATION', 'dueAt'])
    expect(db.assignments).toHaveLength(n)
    await ok(api.assignReviewer(input({ dueAt: '2026-12-01' })))
  })
  it('refuses people who are not reviewers, and the author', async () => {
    const { api, db } = setup()
    for (const userId of ['jordan', 'patel']) expect(await field(api.assignReviewer(input({ reviewer: { userId } })))).toEqual(['VALIDATION', 'reviewer'])
    db.docs.find((d) => d.id === 'doc-active')!.authorEmail = 'new@example.test'
    expect(await field(api.assignReviewer(input({ reviewer: { name: 'N', email: 'NEW@example.test', institutionId: 'college-a' } })))).toEqual(['VALIDATION', 'email'])
    await ok(api.assignReviewer(input({ reviewer: { userId: 'patel' } })))
  })
  it.each(['as-submitted', 'as-cross'])('refuses a second review by the same person on the same rubric (%s)', async (id) => {
    const { api, db } = setup()
    const userId = db.assignments.find((a) => a.id === id)!.reviewer.userId!
    expect(await code(api.assignReviewer(input({ reviewer: { userId }, compensation: unpaid })))).toBe('CONFLICT')
  })
  it.each([['declined', true, true], ['removed', true, false], ['removed', false, true], ['cancelled', true, false], ['cancelled', false, true]] as const)('someone whose work was %s (draft: %s) can be asked again: %s', async (state, draft, again) => {
    const { api, db } = setup()
    const a = db.assignments.find((x) => x.id === 'as-removed')!
    a.state = state; if (!draft) a.progress = null
    const r = await api.assignReviewer(input({ documentId: 'doc-invited', rubricId: 'r-access', reviewer: { userId: 'sam' }, compensation: unpaid }))
    expect(r.ok).toBe(again)
    expect((await ok(api.searchReviewers({ documentId: 'doc-invited', rubricId: 'r-access' }))).find((c) => c.person.id === 'sam')!.alreadyOnRubric).toBe(true)
  })
  it('asks who pays for another or an unknown college only', async () => {
    const { api, db } = setup()
    db.assignments = db.assignments.filter((a) => a.id !== 'as-cross')
    const go = (userId: string, compensation?: AssignInput['compensation']) => api.assignReviewer(input({ reviewer: { userId }, compensation }))
    expect(await field(go('sam'))).toEqual(['VALIDATION', 'paidBy'])
    expect(await field(go('lee'))).toEqual(['VALIDATION', 'paidBy'])
    expect(await field(go('sam', { paidBy: 'someone' as never, homeApprovalConfirmed: true }))).toEqual(['VALIDATION', 'paidBy'])
    expect(await field(go('sam', home(false)))).toEqual(['VALIDATION', 'homeApprovalConfirmed'])
    const last = (b: Book) => work(b, 'r-access').assignments.at(-1)!
    expect(last(await ok(go('sam', home(true)))).compensation).toEqual({ paidBy: 'home_institution', homeApproval: { confirmedAt: MOCK_NOW, confirmedByName: 'Jordan Lee' } })
    expect(last(await ok(go('lee', unpaid))).compensation).toEqual({ paidBy: 'unpaid', homeApproval: null })
    expect(last(await ok(go('kim', { paidBy: 'managing_institution', homeApprovalConfirmed: true }))).compensation).toEqual({ paidBy: 'managing_institution', homeApproval: null })
    expect(last(await ok(go('ben', home(false)))).compensation).toBeNull()
  })
  it('training never blocks', async () => {
    const { api, db } = setup()
    db.training = []
    const b = await ok(api.assignReviewer(input()))
    expect(work(b, 'r-access').assignments.at(-1)!.training).toEqual({ hubCompletedOn: null, rubricCompletedOn: null })
  })
  it('keeps the credit college when the reviewer moves', async () => {
    const { api, db } = setup()
    db.users.find((u) => u.id === 'sam')!.institutionId = 'college-x'
    expect(find(bookIn(await ok(api.getDashboard()), 'doc-active'), 'as-cross').creditInstitution!.id).toBe('college-b')
  })
  it('assigns an email without an account', async () => {
    const { api } = setup()
    const b = await ok(api.assignReviewer(input({ reviewer: { name: ' Gil ', email: ' gil@example.test ', institutionId: 'college-b' }, compensation: unpaid })))
    expect(work(b, 'r-access').assignments.at(-1)).toMatchObject({ reviewer: { userId: null, name: 'Gil', email: 'gil@example.test', institution: { id: 'college-b' } }, creditInstitution: { id: 'college-b' } })
    expect(await code(api.assignReviewer(input({ reviewer: { name: 'Gil', email: 'GIL@example.test', institutionId: 'college-a' } })))).toBe('CONFLICT')
    expect(await field(api.assignReviewer(input({ reviewer: { name: ' ', email: 'x@y.zz', institutionId: null } })))).toEqual(['VALIDATION', 'name'])
    expect(await field(api.assignReviewer(input({ reviewer: { name: 'X', email: 'x', institutionId: null } })))).toEqual(['VALIDATION', 'email'])
    expect(await field(api.assignReviewer(input({ reviewer: { name: 'X', email: 'BEN@example.test', institutionId: 'college-a' } })))).toEqual(['VALIDATION', 'email'])
    const own = await ok(api.assignReviewer(input({ reviewer: { name: 'Own', email: 'own@example.test', institutionId: 'college-a' } })))
    expect(work(own, 'r-access').assignments.at(-1)!.compensation).toBeNull()
  })
  it('removes a reviewer only before they start, and their rubric is open again', async () => {
    const { api } = setup()
    const b = await ok(api.removeReviewer('as-notstarted'))
    expect(work(b, 'r-disc').status).toBe('unassigned')
    expect(find(b, 'as-notstarted')).toMatchObject({ state: 'removed', progress: null, timeline: { endedAt: MOCK_NOW } })
    expect((await history(api, 'doc-active'))[0]).toMatchObject({ type: 'reviewer_removed', reviewerName: 'Ana Ruiz' })
    await ok(api.removeReviewer('as-waiting'))
    for (const id of ['as-cross', 'as-submitted', 'as-returned', 'as-ready', 'as-declined', 'as-removed']) expect([id, await code(api.removeReviewer(id))]).toEqual([id, 'CONFLICT'])
  })
})

describe('follow up (ST-10)', () => {
  it('changes a due date and logs both values', async () => {
    const { api } = setup()
    expect(find(await ok(api.setDueDate('as-overdue', later)), 'as-overdue')).toMatchObject({ dueAt: later, attention: ['inactive'] })
    expect((await history(api, 'doc-active'))[0]).toMatchObject({ type: 'due_date_changed', reviewerName: 'Ben Okoro', change: { field: 'dueAt', from: '2026-11-29', to: later } })
    expect(find(await ok(api.setDueDate('as-overdue', null)), 'as-overdue').dueAt).toBeNull()
    expect(await field(api.setDueDate('as-overdue', before))).toEqual(['VALIDATION', 'dueAt'])
    await ok(api.setDueDate('as-submitted', later)); await ok(api.setDueDate('as-returned', later)); await ok(api.setDueDate('as-waiting', later)); await ok(api.setDueDate('as-notstarted', later))
    for (const id of ['as-ready', 'as-declined', 'as-removed']) expect([id, await code(api.setDueDate(id, later))]).toEqual([id, 'CONFLICT'])
  })
  it('reassigns unfinished work: same pages and date, old draft locked with its numbers, new one blank', async () => {
    const { api, db, as } = setup()
    const old = db.assignments.find((a) => a.id === 'as-overdue')!
    old.pages = [P(1)]
    const b = await ok(api.reassign('as-overdue', { reviewer: { userId: 'nora' } }))
    expect(find(b, 'as-overdue')).toMatchObject({ state: 'removed', progress: { criteriaRated: 3 }, reviewId: null, timeline: { endedAt: MOCK_NOW } })
    expect(work(b, 'r-copy').assignments).toMatchObject([{ reviewer: { userId: 'nora' }, state: 'awaiting_acceptance', pages: [{ url: P(1) }], dueAt: '2026-11-29', progress: null }])
    expect((await history(api, 'doc-active'))[0]).toMatchObject({ type: 'reviewer_reassigned', reviewerName: 'Ben Okoro', change: { field: 'reviewer', from: 'Ben Okoro', to: 'Nora Bell' } })
    expect((await ok(as('ben').listMyAssignments())).map((a) => a.assignmentId)).toEqual(['as-returned'])
  })
  it('keeps no numbers when nothing was started', async () => {
    const { api } = setup()
    expect(find(await ok(api.reassign('as-notstarted', { reviewer: { userId: 'nora' } })), 'as-notstarted').progress).toBeNull()
  })
  it.each(['as-waiting', 'as-notstarted', 'as-cross', 'as-returned'])('can reassign %s', async (id) => { await ok(setup().api.reassign(id, { reviewer: { userId: 'nora' } })) })
  it.each(['as-submitted', 'as-ready', 'as-declined', 'as-removed'])('cannot reassign %s', async (id) => { expect(await code(setup().api.reassign(id, { reviewer: { userId: 'nora' } }))).toBe('CONFLICT') })
  it('applies the same checks, and leaves the old reviewer in place when one fails', async () => {
    const { api, db } = setup()
    const before = JSON.stringify(db)
    expect(await field(api.reassign('as-overdue', { reviewer: { userId: 'sam' } }))).toEqual(['VALIDATION', 'paidBy'])
    expect(await field(api.reassign('as-overdue', { reviewer: { userId: 'patel' } }))).toEqual(['VALIDATION', 'reviewer'])
    expect(await code(api.reassign('as-overdue', { reviewer: { userId: 'ben' } }))).toBe('CONFLICT')
    expect(await code(api.reassign('as-overdue', { reviewer: { userId: 'x' } }))).toBe('NOT_FOUND')
    expect(JSON.stringify(db)).toBe(before)
  })
})

describe('screen (ST-11)', () => {
  it('releases one review and leaves the rest', async () => {
    const { api, db } = setup()
    const others = JSON.stringify(db.assignments.filter((a) => a.id !== 'as-submitted'))
    const b = await ok(api.approveReview('review-as-submitted'))
    expect(find(b, 'as-submitted')).toMatchObject({ state: 'released', timeline: { releasedAt: MOCK_NOW }, attention: [], reviewId: 'review-as-submitted' })
    expect(b.tabs).toEqual(['under-review'])
    expect(JSON.stringify(db.assignments.filter((a) => a.id !== 'as-submitted'))).toBe(others)
    expect((await history(api, 'doc-active'))[0]).toMatchObject({ type: 'review_released', rubric: { id: 'r-access' }, reviewerName: 'Ana Ruiz' })
  })
  it('returns with a note, and the reviewer can edit again', async () => {
    const { api, as } = setup()
    const b = await ok(api.returnReview('review-as-submitted', ' Fix 3 '))
    expect(find(b, 'as-submitted')).toMatchObject({ state: 'returned', returnCount: 1, returnNote: 'Fix 3', reviewId: null, timeline: { submittedAt: null } })
    expect((await ok(as('ana').listMyAssignments())).find((a) => a.assignmentId === 'as-submitted')).toMatchObject({ state: 'returned', returnNote: 'Fix 3', canEdit: true })
    expect((await history(api, 'doc-active'))[0].type).toBe('review_returned')
    expect(JSON.stringify(await history(api, 'doc-active'))).not.toContain('Fix 3')
  })
  it('needs a note', async () => { for (const n of ['', '  ']) expect(await field(setup().api.returnReview('review-as-submitted', n))).toEqual(['VALIDATION', 'note']) })
  it.each(['as-cross', 'as-returned', 'as-notstarted', 'as-waiting', 'as-ready', 'as-removed', 'as-declined'])('cannot decide on %s', async (id) => {
    const { api } = setup()
    expect(await code(api.approveReview(`review-${id}`))).toBe('CONFLICT')
    expect(await code(api.returnReview(`review-${id}`, 'x'))).toBe('CONFLICT')
  })
})

describe('close (ST-12)', () => {
  it('closes finished work directly', async () => {
    const { api } = setup()
    const b = await ok(api.closeCycle('doc-ready'))
    expect([b.closedAt, b.tabs]).toEqual([MOCK_NOW, ['closed']])
    expect((await history(api, 'doc-ready'))[0].type).toBe('cycle_closed')
  })
  it('first says what would be cancelled, and changes nothing', async () => {
    const { api, db } = setup()
    const before = JSON.stringify(db)
    expect((await err(api.closeCycle('doc-active'))).openWork).toEqual({ assignments: 4, submittedReviews: 1 })
    expect((await err(api.closeCycle('doc-active', { cancelOpenWork: false }))).code).toBe('CONFLICT')
    expect(JSON.stringify(db)).toBe(before)
  })
  it('also asks when a rubric never had a reviewer', async () => {
    const { api } = setup()
    await ok(api.updateSubmission('doc-ready', { rubricIds: ['r-access', 'r-copy'] }))
    expect((await err(api.closeCycle('doc-ready'))).openWork).toEqual({ assignments: 0, submittedReviews: 0 })
  })
  it('cancels the rest and keeps the records', async () => {
    const { api, as } = setup()
    await ok(api.approveReview('review-as-submitted'))
    const b = await ok(api.closeCycle('doc-active', { cancelOpenWork: true }))
    expect(all(b).map((a) => [a.assignmentId, a.state]).sort()).toEqual([['as-cross', 'cancelled'], ['as-declined', 'declined'], ['as-notstarted', 'cancelled'], ['as-overdue', 'cancelled'], ['as-submitted', 'released']])
    expect(find(b, 'as-cross')).toMatchObject({ progress: { criteriaRated: 4 }, timeline: { endedAt: MOCK_NOW } })
    expect((await history(api, 'doc-active')).filter((e) => e.type === 'assignment_cancelled').map((e) => e.reviewerName).sort()).toEqual(['Ana Ruiz', 'Ben Okoro', 'Sam Diaz'])
    expect((await ok(as('ana').listMyAssignments())).filter((a) => a.documentId === 'doc-active')).toMatchObject([{ assignmentId: 'as-submitted', canEdit: false }])
    expect(bookIn(await ok(api.getDashboard()), 'doc-active').tabs).toEqual(['closed'])
  })
})

describe('history (ST-14)', () => {
  it('starts with the submission, newest first, stable within one moment', async () => {
    const { api } = setup()
    await ok(api.acceptSubmission('doc-new'))
    await ok(api.assignReviewer(input({ documentId: 'doc-new' })))
    await ok(api.assignReviewer(input({ documentId: 'doc-new', rubricId: 'r-copy' })))
    expect((await history(api, 'doc-new')).map((e) => [e.type, e.rubric?.id ?? null])).toEqual([['reviewer_assigned', 'r-copy'], ['reviewer_assigned', 'r-access'], ['submission_accepted', null], ['submission_received', null]])
    expect((await history(api, 'doc-invited')).at(-1)).toMatchObject({ type: 'submission_received', actorName: 'Jordan Lee', at: '2026-10-22T15:00:00.000Z' })
  })
  it('keeps books apart and hides storage fields', async () => {
    const { api } = setup()
    await ok(api.acceptSubmission('doc-new'))
    expect((await history(api, 'doc-ready')).map((e) => e.type)).toEqual(['submission_received'])
    expect(Object.keys((await history(api, 'doc-new'))[0]).sort()).toEqual(['actorName', 'at', 'change', 'id', 'reviewerName', 'rubric', 'type'])
  })
})

describe('notices (ST-13)', () => {
  it('reports a failed email and keeps the action', async () => {
    const { as } = setup({ emailFails: true })
    const api = as('jordan')
    const n = async (p: Promise<Result<unknown>>) => { const r = await p; return r.ok ? r.notices.map((x) => x.code) : r.error.code }
    expect(await n(api.assignReviewer(input()))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(api.reassign('as-cross', { reviewer: { userId: 'nora' } }))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(api.returnReview('review-as-submitted', 'x'))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(api.registerSubmission('doc-invited', { authorEmail: 'new@example.test', institutionId: 'college-a' }))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(as('dana').grantAccess({ email: 'nora@example.test', institutionId: 'college-a' }))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(api.removeReviewer('as-notstarted'))).toEqual([])
    expect(await n(api.closeCycle('doc-ready'))).toEqual([])
    const other = setup({ emailFails: true }).as('jordan')
    expect(await n(other.approveReview('review-as-submitted'))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(other.registerSubmission('doc-invited', { authorEmail: 'patel@example.test', institutionId: 'college-a' }))).toEqual([])
    expect(await n(setup().api.approveReview('review-as-submitted'))).toEqual([])
    expect(await n(setup({ emailFails: true }).as('ana').declineDocument('doc-invited', 'Conflict of interest: I know the author.'))).toEqual(['EMAIL_NOT_SENT'])
    expect(await n(setup().as('ana').declineDocument('doc-invited', 'x'))).toEqual([])
  })
})

describe("our reviewers' work elsewhere and training (ST-16, ST-18)", () => {
  it('lists only work for other colleges, without ratings or progress', async () => {
    const { api, as } = setup()
    expect(await ok(api.listHomeReviewerWork())).toEqual([{
      assignmentId: 'as-other', reviewer: { userId: 'ana', name: 'Ana Ruiz', email: 'ana@example.test', institution: { id: 'college-a', name: 'College A' } }, forInstitution: { id: 'college-b', name: 'College B' }, resourceTitle: 'College B Chemistry',
      rubric: { id: 'r-access', title: 'Accessibility' }, assignedAt: '2026-11-19T15:00:00.000Z', completedAt: null, compensation: { paidBy: 'home_institution', homeApproval: { confirmedAt: '2026-11-19T15:00:00.000Z', confirmedByName: 'Jordan Lee' } }, training: { hubCompletedOn: '2026-09-15', rubricCompletedOn: '2026-09-20' } }])
    expect((await ok(as('casey').listHomeReviewerWork())).map((w) => [w.assignmentId, w.completedAt])).toEqual([['as-cross', null], ['as-closed', '2026-11-29T15:00:00.000Z']])
    expect((await ok(as('dana').listHomeReviewerWork('college-b'))).map((w) => w.assignmentId)).toEqual(['as-cross', 'as-closed'])
  })
  it('follows the college at assignment time', async () => {
    const { api, as, db } = setup()
    db.users.find((u) => u.id === 'ana')!.institutionId = 'college-b'
    expect((await ok(api.listHomeReviewerWork())).map((w) => w.assignmentId)).toEqual(['as-other'])
    expect((await ok(as('casey').listHomeReviewerWork())).map((w) => w.assignmentId)).not.toContain('as-other')
  })
  it('records, replaces and clears training for one reviewer and one kind', async () => {
    const { api } = setup()
    const set = (rubricId: string | null, completedOn: string | null) => ok(api.recordTraining({ reviewerId: 'ana', training: rubricId ? { kind: 'rubric', rubricId } : { kind: 'hub' }, completedOn }))
    expect((await set('r-copy', '2026-12-01')).rubrics.map((r) => r.completedOn)).toEqual(['2026-09-20', '2026-12-01', null])
    expect((await set('r-copy', '2026-11-01')).rubrics.map((r) => r.completedOn)).toEqual(['2026-09-20', '2026-11-01', null])
    expect((await set('r-copy', null))).toMatchObject({ person: { id: 'ana' }, hubCompletedOn: '2026-09-15' })
    expect((await set(null, null))).toMatchObject({ hubCompletedOn: null, rubrics: [{ completedOn: '2026-09-20' }, { completedOn: null }, { completedOn: null }] })
    const sam = (await ok(api.searchReviewers({ documentId: 'doc-active', rubricId: 'r-access' }))).find((c) => c.person.id === 'sam')!
    expect(sam.training.hubCompletedOn).toBe('2026-10-01')
  })
  it('refuses future or malformed dates', async () => {
    for (const d of ['2026-12-02', '1 Nov 2026', '']) expect(await field(setup().api.recordTraining({ reviewerId: 'ana', training: { kind: 'hub' }, completedOn: d }))).toEqual(['VALIDATION', 'completedOn'])
  })
  it('is for the home college or its district', async () => {
    const { as } = setup()
    const go = (who: string, reviewerId: string) => as(who).recordTraining({ reviewerId, training: { kind: 'hub' }, completedOn: null })
    expect(await code(go('jordan', 'sam'))).toBe('FORBIDDEN')
    expect(await code(go('jordan', 'lee'))).toBe('FORBIDDEN')
    await ok(go('casey', 'sam')); await ok(go('dana', 'sam'))
  })
})

describe('district (ST-19, ST-20, ST-21)', () => {
  it('sees every college of the district and no other', async () => {
    const { as } = setup()
    const d = await ok(as('dana').getDashboard())
    expect([d.access, d.institution.id, d.switchableInstitutions.map((i) => i.id)]).toEqual(['district', 'college-a', ['college-a', 'college-b']])
    expect((await ok(as('dana').getDashboard('college-b'))).books.map((b) => b.id)).toEqual(['doc-other'])
    expect(await code(as('dana').getDashboard('college-x'))).toBe('FORBIDDEN')
    expect(await code(as('dana').getDashboard('office'))).toBe('FORBIDDEN')
  })
  it('stays a district account when it also coordinates one college', async () => {
    const { as } = setup()
    await ok(as('dana').grantAccess({ email: 'dana@example.test', institutionId: 'college-b' }))
    expect((await ok(as('dana').getDashboard())).access).toBe('district')
  })
  it('opens on the own college when it is in the district', async () => {
    const { as, db } = setup()
    db.users.find((u) => u.id === 'dana')!.institutionId = 'college-b'
    expect((await ok(as('dana').getDashboard())).institution.id).toBe('college-b')
  })
  it('shows numbers and coordinators per college', async () => {
    const { as } = setup()
    const o = await ok(as('dana').getDistrictOverview())
    expect(o.district).toEqual({ id: 'district-1', name: 'Example District' })
    expect(o.colleges.map((c) => [c.institution.name, c.bookCounts, c.overdueCount, c.coordinators.map((g) => g.person.name)])).toEqual([
      ['College A', { 'need-assignment': 1, 'under-review': 2, 'need-approval': 1, 'approved': 1, 'closed': 1 }, 1, ['Jordan Lee']],
      ['College B', { 'need-assignment': 0, 'under-review': 1, 'need-approval': 0, 'approved': 0, 'closed': 0 }, 0, ['Casey Wu']]])
    expect(o.admins.map((g) => [g.grantId, g.person.name, g.grantedByName])).toEqual([['g-dana', 'Dana Reed', null]])
  })
  it('steps in under its own name', async () => {
    const { as, api } = setup()
    await ok(as('dana').approveReview('review-as-submitted'))
    expect((await history(api, 'doc-active'))[0]).toMatchObject({ type: 'review_released', actorName: 'Dana Reed' })
  })
  it('adds a coordinator by email, who can work at once', async () => {
    const { as } = setup()
    const o = await ok(as('dana').grantAccess({ email: ' NORA@example.test ', institutionId: 'college-b' }))
    expect(o.colleges[1].coordinators.at(-1)).toMatchObject({ person: { id: 'nora' }, grantedAt: MOCK_NOW, grantedByName: 'Dana Reed' })
    const d = await ok(as('nora').getDashboard())
    expect([d.access, d.institution.id]).toEqual(['coordinator', 'college-b'])
  })
  it('one person can coordinate several colleges', async () => {
    const { as } = setup()
    await ok(as('dana').grantAccess({ email: 'jordan@example.test', institutionId: 'college-b' }))
    const d = await ok(as('jordan').getDashboard())
    expect([d.access, d.institution.id, d.switchableInstitutions.map((i) => i.id)]).toEqual(['coordinator', 'college-a', ['college-a', 'college-b']])
  })
  it('refuses unknown emails, repeats and colleges outside the district', async () => {
    const { as, db } = setup()
    const before = JSON.stringify(db)
    expect(await field(as('dana').grantAccess({ email: 'ghost@example.test', institutionId: 'college-a' }))).toEqual(['NOT_FOUND', 'email'])
    expect(await code(as('dana').grantAccess({ email: 'jordan@example.test', institutionId: 'college-a' }))).toBe('CONFLICT')
    expect(await code(as('dana').grantAccess({ email: 'dana@example.test', institutionId: null }))).toBe('CONFLICT')
    expect(await code(as('dana').grantAccess({ email: 'nora@example.test', institutionId: 'college-x' }))).toBe('FORBIDDEN')
    expect(await code(as('dana').grantAccess({ email: 'nora@example.test', institutionId: 'office' }))).toBe('FORBIDDEN')
    expect(await code(as('dana').revokeAccess('g-riley'))).toBe('FORBIDDEN')
    expect(JSON.stringify(db)).toBe(before)
  })
  it('removed access can be given again, and cannot be removed twice', async () => {
    const { as } = setup()
    const o = await ok(as('dana').revokeAccess('g-jordan'))
    expect(o.colleges[0].coordinators).toEqual([])
    expect(await code(as('dana').revokeAccess('g-jordan'))).toBe('NOT_FOUND')
    await ok(as('dana').grantAccess({ email: 'jordan@example.test', institutionId: 'college-a' }))
    await ok(as('jordan').getDashboard())
  })
  it('a second district account can be added; the last one, or your own, cannot be removed', async () => {
    const { as, db } = setup()
    expect((await err(as('dana').revokeAccess('g-dana'))).message).toBe('The last district account cannot be removed.')
    const o = await ok(as('dana').grantAccess({ email: 'nora@example.test', institutionId: null }))
    expect(o.admins.map((g) => g.person.id)).toEqual(['dana', 'nora'])
    expect((await err(as('dana').revokeAccess('g-dana'))).message).toBe('Ask another district account to remove yours.')
    await ok(as('nora').revokeAccess('g-dana'))
    expect(await code(as('dana').getDashboard())).toBe('FORBIDDEN')
    expect(await code(as('dana').getDistrictOverview())).toBe('FORBIDDEN')
    expect((await ok(as('nora').getDistrictOverview())).admins.map((g) => g.person.id)).toEqual(['nora'])
    expect((await err(as('nora').revokeAccess(db.grants.at(-1)!.id))).message).toBe('The last district account cannot be removed.')
    expect(db.grants.find((g) => g.id === 'g-dana')!.revokedAt).toBe(MOCK_NOW)
  })
  it('never sees a draft either', async () => {
    const { as } = setup()
    const b = bookIn(await ok(as('dana').getDashboard('college-a')), 'doc-active')
    expect(find(b, 'as-cross').reviewId).toBeNull()
  })
})

describe('reviewer (ST-7)', () => {
  it('lists current work only, with its pages, date and return note', async () => {
    const { as } = setup()
    const list = await ok(as('ana').listMyAssignments())
    expect(list.map((a) => [a.assignmentId, a.state, a.canEdit, a.reviewId])).toEqual([
      ['as-submitted', 'submitted', false, 'review-as-submitted'], ['as-notstarted', 'not_started', true, 'review-as-notstarted'],
      ['as-waiting', 'awaiting_acceptance', false, null], ['as-ready', 'released', false, 'review-as-ready'], ['as-other', 'in_progress', true, 'review-as-other']])
    expect(list[1]).toEqual({ assignmentId: 'as-notstarted', documentId: 'doc-active', rubric: { id: 'r-disc', title: 'Disciplinary Appropriateness' }, pages: [{ url: P(1), title: null }, { url: P(2), title: null }], dueAt: '2026-12-11', state: 'not_started', managingInstitution: { id: 'college-a', name: 'College A' }, returnNote: null, reviewId: 'review-as-notstarted', canEdit: true })
    expect((await ok(as('ben').listMyAssignments())).map((a) => [a.assignmentId, a.returnNote, a.canEdit])).toEqual([['as-overdue', null, true], ['as-returned', 'Criterion 3 has no comment.', true]])
    expect((await ok(as('kim').listMyAssignments()))).toEqual([])
  })
  it('shows the return note only while it is returned', async () => {
    const { as, db } = setup()
    db.assignments.find((a) => a.id === 'as-returned')!.state = 'submitted'
    expect((await ok(as('ben').listMyAssignments()))[1].returnNote).toBeNull()
  })
  it('cannot edit in a closed cycle', async () => {
    const { as, db } = setup()
    db.docs.find((d) => d.id === 'doc-active')!.closedAt = MOCK_NOW
    expect((await ok(as('ana').listMyAssignments()))[1].canEdit).toBe(false)
  })
  it('accepts every waiting rubric of the book at once, and nobody else is affected', async () => {
    const { as, api, db } = setup()
    await ok(api.assignReviewer(input({ documentId: 'doc-invited', rubricId: 'r-access', reviewer: { userId: 'ana' } })))
    const others = JSON.stringify(db.assignments.filter((a) => a.reviewer.userId !== 'ana'))
    const list = await ok(as('ana').acceptDocument('doc-invited'))
    expect(list.map((a) => [a.rubric.id, a.state, a.canEdit])).toEqual([['r-copy', 'not_started', true], ['r-access', 'not_started', true]])
    expect(JSON.stringify(db.assignments.filter((a) => a.reviewer.userId !== 'ana'))).toBe(others)
    const b = bookIn(await ok(api.getDashboard()), 'doc-invited')
    expect(find(b, 'as-waiting')).toMatchObject({ timeline: { acceptedAt: MOCK_NOW, startedAt: null }, progress: { criteriaRated: 0, criteriaTotal: 8, commentCount: 0, annotationCount: 0, ratingSpread: { doesNotMeet: 0, exemplifies: 0, exceeds: 0 }, lastActivityAt: null } })
    expect((await history(api, 'doc-invited')).slice(0, 2).map((e) => [e.type, e.reviewerName, e.actorName])).toEqual([['assignment_accepted', 'Ana Ruiz', 'Ana Ruiz'], ['assignment_accepted', 'Ana Ruiz', 'Ana Ruiz']])
  })
  it('asks again when a rubric is added later', async () => {
    const { as, api } = setup()
    await ok(api.assignReviewer(input({ rubricId: 'r-copy', reviewer: { userId: 'ana' } })))
    expect((await ok(as('ana').acceptDocument('doc-active'))).map((a) => a.rubric.id)).toEqual(['r-copy'])
    expect((await ok(as('ana').listMyAssignments())).find((a) => a.assignmentId === 'as-notstarted')!.state).toBe('not_started')
  })
  it('counts the criteria of the right rubric', async () => {
    const { as, api } = setup()
    await ok(api.assignReviewer(input({ rubricId: 'r-disc', reviewer: { userId: 'nora' } })))
    await ok(as('nora').acceptDocument('doc-active'))
    expect(work(bookIn(await ok(api.getDashboard()), 'doc-active'), 'r-disc').assignments.at(-1)!.progress!.criteriaTotal).toBe(7)
  })
  it('declines every waiting rubric with one reason', async () => {
    const { as, api } = setup()
    await ok(api.assignReviewer(input({ documentId: 'doc-invited', rubricId: 'r-access', reviewer: { userId: 'ana' } })))
    expect(await field(as('ana').declineDocument('doc-invited', ' '))).toEqual(['VALIDATION', 'note'])
    expect(await ok(as('ana').declineDocument('doc-invited', ' Busy '))).toBeNull()
    const b = bookIn(await ok(api.getDashboard()), 'doc-invited')
    expect(b.rubrics.map((r) => r.pastAssignments.filter((a) => a.reviewer.userId === 'ana').map((a) => [a.state, a.declineNote, a.timeline.endedAt]))).toEqual([[['declined', 'Busy', MOCK_NOW]], [['declined', 'Busy', MOCK_NOW]]])
    expect((await history(api, 'doc-invited')).slice(0, 2).map((e) => e.type)).toEqual(['assignment_declined', 'assignment_declined'])
    expect(JSON.stringify(await history(api, 'doc-invited'))).not.toContain('Busy')
  })
  it('answers only once, and only for oneself', async () => {
    const { as } = setup()
    for (const who of ['nora', 'sam']) expect(await code(as(who).acceptDocument('doc-invited'))).toBe('CONFLICT')
    expect(await code(as('ben').declineDocument('doc-invited', 'x'))).toBe('CONFLICT')
    expect(await code(as('ana').acceptDocument('doc-other'))).toBe('CONFLICT')
    await ok(as('ana').acceptDocument('doc-invited'))
    expect(await code(as('ana').acceptDocument('doc-invited'))).toBe('CONFLICT')
    expect(await code(as('ana').declineDocument('doc-invited', 'x'))).toBe('CONFLICT')
  })
})
