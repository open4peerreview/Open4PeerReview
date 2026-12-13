// The real backend's TypeScript side, with the database stubbed out. The database functions
// themselves are tested with pgTAP (supabase/tests/database/coordinator_*.test.sql).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockApi } from '../../lib/coordinator/mock'
import { createFixtures, MOCK_NOW } from '../../lib/coordinator/mock/fixtures'
import type { ModelData } from '../../lib/coordinator/model'
import { createRealApi, type Rpc } from '../../lib/coordinator/real'
import type { Page } from '../../lib/coordinator/real/page'

const now = () => MOCK_NOW
const COLLEGE = '00000000-0000-0000-0000-00000000000a'
const BOOK = '00000000-0000-0000-0000-00000000000b'

/** A database that answers each function from a table, and records the calls. */
const stub = (answers: Record<string, Awaited<ReturnType<Rpc>>>) => {
  const calls: [string, Record<string, unknown>][] = []
  const rpc: Rpc = async (fn, args) => { calls.push([fn, args]); return answers[fn] ?? { data: null, error: { message: 'no stub' } } }
  return { calls, api: createRealApi({ rpc, now, readPage: async () => null }) }
}
const snapshotOf = (institutionId: string) => ({ data: { userId: 'jordan', institutionId, data: createFixtures() }, error: null })
const raised = (message: string, details: string) => ({ data: null, error: { code: 'P0001', message, details } })
/** The sample data, with one book under a uuid as the database has it. */
const withBook = (from: string): ModelData => {
  const db = createFixtures(), to = (id: string) => (id === from ? BOOK : id)
  db.docs.forEach((d) => { d.id = to(d.id) })
  db.assignments.forEach((a) => { a.docId = to(a.docId) })
  db.events.forEach((e) => { e.docId = to(e.docId) })
  db.asks.forEach((a) => { a.docId = to(a.docId) })
  return db
}
const answer = (db: ModelData, documentId: string | null = null) =>
  ({ data: { userId: 'jordan', institutionId: 'college-a', documentId, data: db }, error: null })

afterEach(() => vi.restoreAllMocks())

describe('getDashboard', () => {
  it('builds the same dashboard as the sample data from the same snapshot', async () => {
    const { api, calls } = stub({ coordinator_dashboard_snapshot: snapshotOf('college-a') })
    const real = await api.getDashboard()
    const mock = await createMockApi({ userId: 'jordan', now }).getDashboard()
    expect(real).toEqual(mock)
    expect(calls).toEqual([['coordinator_dashboard_snapshot', { p_institution_id: null }]])
  })

  it('shows the college the database chose', async () => {
    const { api, calls } = stub({ coordinator_dashboard_snapshot: { data: { userId: 'dana', institutionId: 'college-b', data: createFixtures() }, error: null } })
    const r = await api.getDashboard(COLLEGE)
    expect(r.ok && r.data.institution.id).toBe('college-b')
    expect(calls[0][1]).toEqual({ p_institution_id: COLLEGE })
  })

  it('passes on the database\'s answer as a contract error', async () => {
    const { api } = stub({ coordinator_dashboard_snapshot: raised('FORBIDDEN', 'You do not have access to this college.') })
    expect(await api.getDashboard()).toEqual({ ok: false, error: { code: 'FORBIDDEN', message: 'You do not have access to this college.' } })
  })

  it('treats a refused anonymous call as signed out', async () => {
    const { api } = stub({ coordinator_dashboard_snapshot: { data: null, error: { code: '42501', message: 'permission denied for function coordinator_dashboard_snapshot' } } })
    expect(await api.getDashboard()).toEqual({ ok: false, error: { code: 'NOT_AUTHENTICATED', message: 'Please sign in.' } })
  })

  it('never shows an unexpected database error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { api } = stub({ coordinator_dashboard_snapshot: { data: null, error: { code: '42P01', message: 'relation "secret_table" does not exist' } } })
    await expect(api.getDashboard()).rejects.toThrow('The coordinator dashboard could not load. Please try again.')
  })

  it('refuses a college id that is not a uuid without asking the database', async () => {
    const { api, calls } = stub({})
    expect(await api.getDashboard('college-a')).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
    expect(calls).toEqual([])
  })
})

describe('acceptSubmission', () => {
  it('accepts in the database and shows the book from the same answer', async () => {
    const db = withBook('doc-new')
    db.docs.find((d) => d.id === BOOK)!.acceptedAt = MOCK_NOW
    const { api, calls } = stub({ coordinator_accept_submission: answer(db) })
    const r = await api.acceptSubmission(BOOK)
    expect(r.ok && [r.data.id, r.data.acceptedAt]).toEqual([BOOK, MOCK_NOW])
    expect(calls).toEqual([['coordinator_accept_submission', { p_document_id: BOOK }]])
  })

  it('passes on CONFLICT from the database', async () => {
    const { api, calls } = stub({ coordinator_accept_submission: raised('CONFLICT', 'This submission is already accepted.') })
    expect(await api.acceptSubmission(BOOK)).toEqual({ ok: false, error: { code: 'CONFLICT', message: 'This submission is already accepted.' } })
    expect(calls).toHaveLength(1)
  })

  it('answers NOT_FOUND for an id that is not a uuid', async () => {
    const { api, calls } = stub({})
    expect(await api.acceptSubmission('doc-new')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('getHistory', () => {
  it('builds the same history as the sample data', async () => {
    const { api, calls } = stub({ coordinator_book_history: answer(withBook('doc-active')) })
    const mock = await createMockApi({ db: withBook('doc-active'), userId: 'jordan', now }).getHistory(BOOK)
    expect(await api.getHistory(BOOK)).toEqual(mock)
    expect(mock).toMatchObject({ ok: true, data: [{ type: 'submission_accepted' }, { type: 'submission_received' }] })
    expect(calls).toEqual([['coordinator_book_history', { p_document_id: BOOK }]])
  })

  it('passes on FORBIDDEN from the database', async () => {
    const { api } = stub({ coordinator_book_history: raised('FORBIDDEN', 'Another college manages this book.') })
    expect(await api.getHistory(BOOK)).toEqual({ ok: false, error: { code: 'FORBIDDEN', message: 'Another college manages this book.' } })
  })

  it('answers NOT_FOUND for an id that is not a uuid', async () => {
    const { api, calls } = stub({})
    expect(await api.getHistory('doc-active')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('searchReviewers', () => {
  it('finds the same reviewers as the sample data, with and without filters', async () => {
    const { api, calls } = stub({ coordinator_reviewer_search: answer(withBook('doc-active')) })
    const mock = createMockApi({ db: withBook('doc-active'), userId: 'jordan', now })
    for (const query of [{ documentId: BOOK, rubricId: 'r-access' }, { documentId: BOOK, rubricId: 'r-disc', text: 'bio' }]) {
      const expected = await mock.searchReviewers(query)
      expect(expected).toMatchObject({ ok: true })
      expect(await api.searchReviewers(query)).toEqual(expected)
    }
    expect(calls).toEqual([['coordinator_reviewer_search', { p_document_id: BOOK }], ['coordinator_reviewer_search', { p_document_id: BOOK }]])
  })

  it('uses the database\'s workload totals when it sends them', async () => {
    const db = withBook('doc-active')
    const query = { documentId: BOOK, rubricId: db.docs.find((d) => d.id === BOOK)!.rubricIds[0] }
    const someone = (await createRealApi({ rpc: async () => answer(withBook('doc-active')), now, readPage: async () => null }).searchReviewers(query))
    const first = someone.ok ? someone.data[0] : null
    db.workload = [{ userId: first!.person.id, activeCount: 7, nextDueAt: '2027-01-02', completed: [{ rubricId: query.rubricId, count: 3 }] }]
    db.assignments = db.assignments.filter((a) => a.docId === BOOK)
    const { api } = stub({ coordinator_reviewer_search: answer(db) })
    const r = await api.searchReviewers(query)
    const c = r.ok ? r.data.find((x) => x.person.id === first!.person.id) : null
    expect([c?.activeCount, c?.nextDueAt, c?.completedByRubric.map((x) => [x.rubric.id, x.count])])
      .toEqual([7, '2027-01-02', [[query.rubricId, 3]]])
    const other = r.ok ? r.data.find((x) => x.person.id !== first!.person.id) : null
    expect([other?.activeCount, other?.nextDueAt, other?.completedByRubric]).toEqual([0, null, []])
  })

  it('answers NOT_FOUND for a rubric the book does not use', async () => {
    const { api } = stub({ coordinator_reviewer_search: answer(withBook('doc-active')) })
    expect(await api.searchReviewers({ documentId: BOOK, rubricId: 'r-none' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  })

  it('answers NOT_FOUND for a book id that is not a uuid', async () => {
    const { api, calls } = stub({})
    expect(await api.searchReviewers({ documentId: 'doc-active', rubricId: 'r-access' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('listHomeReviewerWork', () => {
  it('lists the same work as the sample data', async () => {
    const { api, calls } = stub({ coordinator_home_reviewer_work: snapshotOf('college-a') })
    const mock = await createMockApi({ userId: 'jordan', now }).listHomeReviewerWork()
    expect(mock).toMatchObject({ ok: true, data: [{ assignmentId: 'as-other' }] })
    expect(await api.listHomeReviewerWork()).toEqual(mock)
    expect(calls).toEqual([['coordinator_home_reviewer_work', { p_institution_id: null }]])
  })

  it('refuses a college id that is not a uuid without asking the database', async () => {
    const { api, calls } = stub({})
    expect(await api.listHomeReviewerWork('college-a')).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
    expect(calls).toEqual([])
  })
})

describe('getDistrictOverview', () => {
  it('builds the same overview as the sample data', async () => {
    const { api, calls } = stub({ coordinator_district_overview: { data: { userId: 'dana', districtId: 'district-1', data: createFixtures() }, error: null } })
    expect(await api.getDistrictOverview()).toEqual(await createMockApi({ userId: 'dana', now }).getDistrictOverview())
    expect(calls).toEqual([['coordinator_district_overview', {}]])
  })

  it('passes on FORBIDDEN for a college account', async () => {
    const { api } = stub({ coordinator_district_overview: raised('FORBIDDEN', 'Only a district account can do this.') })
    expect(await api.getDistrictOverview()).toEqual({ ok: false, error: { code: 'FORBIDDEN', message: 'Only a district account can do this.' } })
  })
})

describe('writes', () => {
  const NO_EMAIL = [{ code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' }]

  it('setDueDate saves in the database and shows the book it returns', async () => {
    const db = withBook('doc-active')
    const { api, calls } = stub({ coordinator_set_due_date: answer(db, BOOK) })
    const r = await api.setDueDate('as-cross', '2099-01-01')
    expect(r.ok && r.data.id).toBe(BOOK)
    expect(calls).toEqual([['coordinator_set_due_date', { p_assignment_id: 'as-cross', p_due_at: '2099-01-01' }]])
  })

  it('refuses a day that does not exist without asking the database', async () => {
    const { api, calls } = stub({})
    for (const day of ['2099-02-30', '2099-13-01', '2099-00-10']) {
      expect(await api.setDueDate('as-cross', day)).toEqual(
        { ok: false, error: { code: 'VALIDATION', message: 'Choose today or a later date.', field: 'dueAt' } })
    }
    expect(calls).toEqual([])
  })

  it('takes ids only as the API gives them out, in lowercase', async () => {
    const { api, calls } = stub({})
    expect(await api.approveReview(BOOK.toUpperCase())).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })

  it('passes on VALIDATION with the field the database names', async () => {
    const { api } = stub({ coordinator_return_review: { data: null, error: { code: 'P0001', message: 'VALIDATION', details: 'Write a note for the reviewer.', hint: 'note' } } })
    expect(await api.returnReview(BOOK, ' ')).toEqual(
      { ok: false, error: { code: 'VALIDATION', message: 'Write a note for the reviewer.', field: 'note' } })
  })

  it('approve and return say that no email was sent', async () => {
    const { api, calls } = stub({
      coordinator_approve_review: answer(withBook('doc-active'), BOOK),
      coordinator_return_review: answer(withBook('doc-active'), BOOK),
    })
    const approved = await api.approveReview(COLLEGE)
    const returned = await api.returnReview(COLLEGE, 'Add evidence.')
    expect([approved.ok && approved.notices, returned.ok && returned.notices]).toEqual([NO_EMAIL, NO_EMAIL])
    expect(calls).toEqual([
      ['coordinator_approve_review', { p_review_id: COLLEGE }],
      ['coordinator_return_review', { p_review_id: COLLEGE, p_note: 'Add evidence.' }],
    ])
  })

  it('recordTraining returns the reviewer as their college lists them', async () => {
    const { api, calls } = stub({ coordinator_record_training: answer(createFixtures()) })
    const r = await api.recordTraining({ reviewerId: COLLEGE, training: { kind: 'rubric', rubricId: BOOK }, completedOn: '2026-10-01' })
    expect(r).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } }) // the stub's data has no such person
    expect(calls).toEqual([['coordinator_record_training', { p_reviewer_id: COLLEGE, p_rubric_id: BOOK, p_completed_on: '2026-10-01' }]])
    const db = createFixtures()
    const ana = db.users.find((u) => u.id === 'ana')!
    ana.id = COLLEGE
    const ok = await stub({ coordinator_record_training: answer(db) }).api.recordTraining({ reviewerId: COLLEGE, training: { kind: 'hub' }, completedOn: null })
    expect(ok.ok && ok.data.person.id).toBe(COLLEGE)
  })

  it('logContact sends each kind with only its own details', async () => {
    const { api, calls } = stub({ coordinator_log_contact: { data: null, error: null } })
    expect(await api.logContact({ kind: 'availability_asked', documentId: BOOK, rubricId: COLLEGE, pages: ['https://x.test/1'], dueAt: '2099-03-01' }))
      .toEqual({ ok: true, data: null, notices: [] })
    await api.logContact({ kind: 'reminder_sent', assignmentId: `${BOOK}:${COLLEGE}` })
    await api.logContact({ kind: 'author_reminded', documentId: BOOK })
    const none = { p_rubric_id: null, p_pages: null, p_due_at: null }
    expect(calls).toEqual([
      ['coordinator_log_contact', { p_kind: 'availability_asked', p_document_id: BOOK, p_assignment_id: null, p_rubric_id: COLLEGE, p_pages: ['https://x.test/1'], p_due_at: '2099-03-01' }],
      ['coordinator_log_contact', { p_kind: 'reminder_sent', p_document_id: null, p_assignment_id: `${BOOK}:${COLLEGE}`, ...none }],
      ['coordinator_log_contact', { p_kind: 'author_reminded', p_document_id: BOOK, p_assignment_id: null, ...none }],
    ])
  })

  it('answers NOT_FOUND for ids that are not uuids without asking the database', async () => {
    const { api, calls } = stub({})
    expect(await api.approveReview('review-1')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(await api.recordTraining({ reviewerId: 'ana', training: { kind: 'hub' }, completedOn: null })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(await api.logContact({ kind: 'author_reminded', documentId: 'doc-1' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('submissions', () => {
  const NO_EMAIL = [{ code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' }]
  const invited = (yes: boolean) => ({ data: { ...answer(withBook('doc-new'), BOOK).data, invited: yes }, error: null })

  it('registerSubmission says no email was sent only when the author was invited', async () => {
    const first = stub({ coordinator_register_submission: invited(true) })
    const r = await first.api.registerSubmission(BOOK, { authorEmail: 'new@example.test', institutionId: COLLEGE })
    expect(r.ok && [r.data.id, r.notices]).toEqual([BOOK, NO_EMAIL])
    expect(first.calls).toEqual([['coordinator_register_submission', { p_document_id: BOOK, p_author_email: 'new@example.test', p_institution_id: COLLEGE }]])
    const joined = await stub({ coordinator_register_submission: invited(false) }).api.registerSubmission(BOOK, { authorEmail: 'a@example.test', institutionId: COLLEGE })
    expect(joined.ok && joined.notices).toEqual([])
  })

  it('updateSubmission sends only the fields given', async () => {
    const { api, calls } = stub({ coordinator_update_submission: answer(withBook('doc-new'), BOOK) })
    const r = await api.updateSubmission(BOOK, { title: 'New title', thirdPartyDisclosure: null, sourceUrl: undefined })
    expect(r.ok && r.data.id).toBe(BOOK)
    expect(JSON.parse(JSON.stringify(calls))).toEqual([['coordinator_update_submission', { p_document_id: BOOK, p_changes: { title: 'New title', thirdPartyDisclosure: null } }]])
  })

  it('updateSubmission reads a new link\'s page only when the database asks for it', async () => {
    const asks = { data: null, error: { code: 'P0001', message: 'CONFLICT', details: 'The new page has not been read yet.', hint: 'page' } }
    const setup = (page: Page | null) => {
      const calls: Record<string, unknown>[] = [], read: string[] = []
      const rpc: Rpc = async (_fn, args) => { calls.push(args); return args.p_page ? answer(withBook('doc-new'), BOOK) : asks }
      return { calls, read, api: createRealApi({ rpc, now, readPage: async (url) => { read.push(url); return page } }) }
    }
    const page = { platform: 'OpenStax', fingerprint: 'ab'.repeat(32) }, changes = { sourceUrl: 'https://x.test/new' }
    const good = setup(page)
    expect((await good.api.updateSubmission(BOOK, changes)).ok).toBe(true)
    expect([good.read, good.calls]).toEqual([['https://x.test/new'], [{ p_document_id: BOOK, p_changes: changes }, { p_document_id: BOOK, p_changes: changes, p_page: page }]])
    const bad = setup(null)
    expect(await bad.api.updateSubmission(BOOK, changes)).toMatchObject({ ok: false, error: { code: 'VALIDATION', field: 'sourceUrl' } })
    expect(bad.calls).toHaveLength(1)
  })

  it('refuses ids that are not uuids without asking the database', async () => {
    const { api, calls } = stub({})
    expect(await api.registerSubmission('doc-new', { authorEmail: 'a@example.test', institutionId: COLLEGE })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(await api.registerSubmission(BOOK, { authorEmail: 'a@example.test', institutionId: 'college-a' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
    expect(await api.updateSubmission('doc-new', { title: 'x' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('assignments', () => {
  const NO_EMAIL = [{ code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' }]
  const book = () => answer(withBook('doc-active'), BOOK)

  it('assignReviewer sends an account or an invitation, and says no email was sent', async () => {
    const { api, calls } = stub({ coordinator_assign_reviewer: book() })
    const r = await api.assignReviewer({ documentId: BOOK, rubricId: COLLEGE, pages: null, dueAt: '2099-01-01', reviewer: { userId: COLLEGE } })
    expect(r.ok && [r.data.id, r.notices]).toEqual([BOOK, NO_EMAIL])
    await api.assignReviewer({ documentId: BOOK, rubricId: COLLEGE, pages: ['https://x.test/1'], dueAt: null,
      reviewer: { name: 'New', email: 'new@example.test', institutionId: null }, compensation: { paidBy: 'unpaid', homeApprovalConfirmed: false } })
    const shared = { p_document_id: BOOK, p_rubric_id: COLLEGE }
    expect(calls).toEqual([
      ['coordinator_assign_reviewer', { ...shared, p_pages: null, p_due_at: '2099-01-01', p_reviewer_id: COLLEGE, p_name: null, p_email: null,
        p_institution_id: null, p_paid_by: null, p_home_approval_confirmed: false }],
      ['coordinator_assign_reviewer', { ...shared, p_pages: ['https://x.test/1'], p_due_at: null, p_reviewer_id: null, p_name: 'New',
        p_email: 'new@example.test', p_institution_id: null, p_paid_by: 'unpaid', p_home_approval_confirmed: false }],
    ])
  })

  it('removeReviewer and reassign show the book; only reassign says no email was sent', async () => {
    const { api, calls } = stub({ coordinator_remove_reviewer: book(), coordinator_reassign: book() })
    const removed = await api.removeReviewer(`${BOOK}:${COLLEGE}`)
    const moved = await api.reassign(BOOK, { reviewer: { userId: COLLEGE } })
    expect([removed.ok && removed.notices, moved.ok && moved.notices]).toEqual([[], NO_EMAIL])
    expect(calls.map((c) => c[0])).toEqual(['coordinator_remove_reviewer', 'coordinator_reassign'])
    expect(calls[1][1]).toMatchObject({ p_assignment_id: BOOK, p_reviewer_id: COLLEGE })
  })

  it('closeCycle passes on what would be cancelled', async () => {
    const { api, calls } = stub({ coordinator_close_cycle: { data: null, error: { code: 'P0001', message: 'CONFLICT', details: 'Some work is not finished.', hint: '{"assignments": 2, "submittedReviews": 1}' } } })
    expect(await api.closeCycle(BOOK)).toEqual({ ok: false, error: { code: 'CONFLICT', message: 'Some work is not finished.', openWork: { assignments: 2, submittedReviews: 1 } } })
    expect(calls).toEqual([['coordinator_close_cycle', { p_document_id: BOOK, p_cancel_open_work: false }]])
    const closed = await stub({ coordinator_close_cycle: book() }).api.closeCycle(BOOK, { cancelOpenWork: true })
    expect(closed.ok && closed.notices).toEqual([])
  })

  it('refuses ids that are not uuids without asking the database', async () => {
    const { api, calls } = stub({})
    const input = { documentId: BOOK, rubricId: COLLEGE, pages: null, dueAt: null }
    expect(await api.assignReviewer({ ...input, documentId: 'doc-1', reviewer: { userId: COLLEGE } })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(await api.assignReviewer({ ...input, reviewer: { userId: 'ana' } })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(await api.assignReviewer({ ...input, reviewer: { name: 'N', email: 'n@example.test', institutionId: 'college-a' } }))
      .toMatchObject({ ok: false, error: { code: 'VALIDATION', field: 'institutionId' } })
    expect(await api.closeCycle('doc-1')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('district access', () => {
  const dana = (db = createFixtures()) => ({ data: { userId: 'dana', districtId: 'district-1', data: db }, error: null })

  it('grantAccess saves in the database, returns the overview and says no email was sent', async () => {
    const { api, calls } = stub({ coordinator_grant_access: dana() })
    const r = await api.grantAccess({ email: 'new@example.test', institutionId: COLLEGE })
    const mock = await createMockApi({ userId: 'dana', now }).getDistrictOverview()
    expect(r).toEqual({ ok: true, data: mock.ok && mock.data, notices: [{ code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' }] })
    expect(calls).toEqual([['coordinator_grant_access', { p_email: 'new@example.test', p_institution_id: COLLEGE }]])
  })

  it('passes on NOT_FOUND with the field the database names', async () => {
    const { api } = stub({ coordinator_grant_access: { data: null, error: { code: 'P0001', message: 'NOT_FOUND', details: 'No account uses this email. Ask them to sign up first.', hint: 'email' } } })
    expect(await api.grantAccess({ email: 'x@example.test', institutionId: null })).toEqual(
      { ok: false, error: { code: 'NOT_FOUND', message: 'No account uses this email. Ask them to sign up first.', field: 'email' } })
  })

  it('revokeAccess returns the overview', async () => {
    const { api, calls } = stub({ coordinator_revoke_access: dana() })
    expect((await api.revokeAccess(BOOK)).ok).toBe(true)
    expect(calls).toEqual([['coordinator_revoke_access', { p_grant_id: BOOK }]])
  })

  it('refuses ids that are not uuids without asking the database', async () => {
    const { api, calls } = stub({})
    expect(await api.grantAccess({ email: 'x@example.test', institutionId: 'college-a' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
    expect(await api.revokeAccess('g-jordan')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})

describe('listMyAssignments', () => {
  it('lists the same work as the sample data', async () => {
    const { api, calls } = stub({ coordinator_my_assignments: { data: { userId: 'ana', data: createFixtures() }, error: null } })
    expect(await api.listMyAssignments()).toEqual(await createMockApi({ userId: 'ana', now }).listMyAssignments())
    expect(calls).toEqual([['coordinator_my_assignments', {}]])
  })
})

describe('answering', () => {
  it('acceptDocument returns only the work just accepted', async () => {
    const db = createFixtures()
    const mine = db.assignments.filter((a) => a.reviewer.userId === 'ana' && !a.endedAt)
    const { api, calls } = stub({ coordinator_accept_document: { data: { userId: 'ana', accepted: [mine[0].id], data: db }, error: null } })
    const r = await api.acceptDocument(BOOK)
    expect(r.ok && r.data.map((a) => a.assignmentId)).toEqual([mine[0].id])
    expect(calls).toEqual([['coordinator_accept_document', { p_document_id: BOOK }]])
  })

  it('declineDocument sends the note and says no email was sent', async () => {
    const { api, calls } = stub({ coordinator_decline_document: { data: null, error: null } })
    expect(await api.declineDocument(BOOK, 'Too busy')).toEqual({ ok: true, data: null, notices: [{ code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' }] })
    expect(calls).toEqual([['coordinator_decline_document', { p_document_id: BOOK, p_note: 'Too busy' }]])
  })

  it('refuses ids that are not uuids without asking the database', async () => {
    const { api, calls } = stub({})
    expect(await api.acceptDocument('doc-1')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(await api.declineDocument('doc-1', 'x')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
    expect(calls).toEqual([])
  })
})
