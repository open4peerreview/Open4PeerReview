import { beforeEach, describe, expect, it, vi } from 'vitest'

// The reviewer's "Accept" on the dashboard (old server action), against a fake database.
// The database refuses a review row without an open assignment unless the book is in
// the public pool, so accept must only create rows for assigned rubrics, or for every
// rubric of a public book.
const db = vi.hoisted(() => ({
  assignments: [] as { rubric_id: string | null }[],
  documentRubrics: [] as { rubric_id: string }[],
  document: null as null | { submission_scope: string[]; is_draft: boolean; author_id: string },
  upserted: null as null | { rubric_id: string }[],
  filters: [] as unknown[],
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/queries', () => ({
  createDocumentAssignments: async () => {},
  assignRubrics: async () => {},
  updateDocumentContent: async () => {},
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'reviewer-1' } } }) },
    from: (table: string) => {
      const rows =
        table === 'document_assignments' ? db.assignments
        : table === 'document_rubrics' ? db.documentRubrics
        : table === 'rubrics' ? [{ id: 'preset-1' }]
        : []
      const query = {
        select: () => query,
        eq: (...args: unknown[]) => { if (table === 'document_assignments') db.filters.push(['eq', ...args]); return query },
        is: (...args: unknown[]) => { if (table === 'document_assignments') db.filters.push(['is', ...args]); return query },
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: table === 'documents' ? db.document : null, error: null }),
        then: (resolve: (r: { data: unknown; error: null }) => void) => resolve({ data: rows, error: null }),
        upsert: async (values: { rubric_id: string }[]) => {
          if (table === 'reviews') db.upserted = values
          return { error: null }
        },
        update: () => ({ eq: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }),
      }
      return query
    },
  }),
}))

import { acceptDocument } from '@/app/coordinator/actions'

beforeEach(() => {
  db.assignments = []
  db.documentRubrics = [{ rubric_id: 'r-access' }, { rubric_id: 'r-copy' }, { rubric_id: 'r-udl' }]
  db.document = { submission_scope: ['organization'], is_draft: false, author_id: 'author-1' }
  db.upserted = null
  db.filters = []
})

describe('accepting a book on the reviewer dashboard', () => {
  it('refuses a college book the reviewer is not assigned, without creating a review', async () => {
    await expect(acceptDocument('doc-1')).rejects.toThrow('You are not assigned to review this document.')
    expect(db.upserted).toBeNull()
  })

  it('only counts the reviewer\'s own open assignments of this book', async () => {
    db.assignments = [{ rubric_id: 'r-copy' }]
    await acceptDocument('doc-1')
    expect(db.filters).toEqual(expect.arrayContaining([
      ['eq', 'document_id', 'doc-1'],
      ['eq', 'reviewer_id', 'reviewer-1'],
      ['is', 'declined_at', null],
      ['is', 'removed_at', null],
      ['is', 'cancelled_at', null],
    ]))
  })

  it('creates a review only for the rubrics assigned, not every rubric of the book', async () => {
    db.assignments = [{ rubric_id: 'r-copy' }, { rubric_id: 'r-udl' }]
    await acceptDocument('doc-1')
    expect(db.upserted?.map(r => r.rubric_id)).toEqual(['r-copy', 'r-udl'])
  })

  it('creates a review for every rubric of the book on a whole-book assignment', async () => {
    db.assignments = [{ rubric_id: null }]
    await acceptDocument('doc-1')
    expect(db.upserted?.map(r => r.rubric_id)).toEqual(['r-access', 'r-copy', 'r-udl'])
  })

  it('falls back to the preset rubric on a whole-book assignment of a book without rubrics', async () => {
    db.assignments = [{ rubric_id: null }]
    db.documentRubrics = []
    await acceptDocument('doc-1')
    expect(db.upserted?.map(r => r.rubric_id)).toEqual(['preset-1'])
  })

  it('starts every rubric of a public-pool book without an assignment', async () => {
    db.document = { submission_scope: ['public'], is_draft: false, author_id: 'author-1' }
    await acceptDocument('doc-1')
    expect(db.upserted?.map(r => r.rubric_id)).toEqual(['r-access', 'r-copy', 'r-udl'])
  })

  it('falls back to the preset rubric on a public-pool book without rubrics', async () => {
    db.document = { submission_scope: ['public'], is_draft: false, author_id: 'author-1' }
    db.documentRubrics = []
    await acceptDocument('doc-1')
    expect(db.upserted?.map(r => r.rubric_id)).toEqual(['preset-1'])
  })

  it('refuses a public-pool book that is still a draft', async () => {
    db.document = { submission_scope: ['public'], is_draft: true, author_id: 'author-1' }
    await expect(acceptDocument('doc-1')).rejects.toThrow('You are not assigned to review this document.')
    expect(db.upserted).toBeNull()
  })

  it('refuses the author reviewing their own public-pool book', async () => {
    db.document = { submission_scope: ['public'], is_draft: false, author_id: 'reviewer-1' }
    await expect(acceptDocument('doc-1')).rejects.toThrow('You are not assigned to review this document.')
    expect(db.upserted).toBeNull()
  })
})
