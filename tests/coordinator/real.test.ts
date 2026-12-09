// The real backend's TypeScript side, with the database stubbed out. The database functions
// themselves are tested with pgTAP (supabase/tests/database/coordinator_*.test.sql).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockApi } from '../../lib/coordinator/mock'
import { createFixtures, MOCK_NOW } from '../../lib/coordinator/mock/fixtures'
import type { ModelData } from '../../lib/coordinator/model'
import { createRealApi, type Rpc } from '../../lib/coordinator/real'

const now = () => MOCK_NOW
const COLLEGE = '00000000-0000-0000-0000-00000000000a'
const BOOK = '00000000-0000-0000-0000-00000000000b'

/** A database that answers each function from a table, and records the calls. */
const stub = (answers: Record<string, Awaited<ReturnType<Rpc>>>) => {
  const calls: [string, Record<string, unknown>][] = []
  const rpc: Rpc = async (fn, args) => { calls.push([fn, args]); return answers[fn] ?? { data: null, error: { message: 'no stub' } } }
  return { calls, api: createRealApi({ rpc, now }) }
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
const answer = (db: ModelData) => ({ data: { userId: 'jordan', institutionId: 'college-a', data: db }, error: null })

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
  it('accepts in the database, then reads the college again', async () => {
    const db = createFixtures()
    db.docs.find((d) => d.id === 'doc-new')!.id = BOOK
    const { api, calls } = stub({
      coordinator_accept_submission: { data: COLLEGE, error: null },
      coordinator_dashboard_snapshot: { data: { userId: 'jordan', institutionId: 'college-a', data: db }, error: null },
    })
    const r = await api.acceptSubmission(BOOK)
    expect(r.ok && r.data.id).toBe(BOOK)
    expect(calls).toEqual([
      ['coordinator_accept_submission', { p_document_id: BOOK }],
      ['coordinator_dashboard_snapshot', { p_institution_id: COLLEGE }],
    ])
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

it('answers NOT_IMPLEMENTED for functions not connected yet', async () => {
  const { api, calls } = stub({})
  expect(await api.listMyAssignments()).toMatchObject({ ok: false, error: { code: 'NOT_IMPLEMENTED' } })
  expect(calls).toEqual([])
})
