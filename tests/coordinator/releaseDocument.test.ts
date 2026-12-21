import { beforeEach, describe, expect, it, vi } from 'vitest'

// The old coordinator page's server actions, against a fake database.
const db = vi.hoisted(() => ({
  releaseError: null as Error | null,
  manages: true,
  calls: [] as unknown[],
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/queries', () => ({
  createDocumentAssignments: async (_client: unknown, documentId: string, reviewerIds: string[]) => {
    db.calls.push(['assign', documentId, reviewerIds])
  },
  assignRubrics: async () => {},
  updateDocumentContent: async () => {},
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'coordinator-1' } } }) },
    rpc: async (fn: string, args: unknown) => {
      if (fn === 'is_org_coordinator_for_document') return { data: db.manages, error: null }
      db.calls.push([fn, args])
      return { error: db.releaseError }
    },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: table === 'reviews' ? { document_id: 'doc-1' } : null }),
        // What row level security does to a coordinator's update: no row, no error.
        update: () => {
          db.calls.push(['update', table])
          return { eq: async () => ({ error: null }) }
        },
      }
      return query
    },
  }),
}))

import { approveReview, assignAndReleaseDocument, releaseDocument, returnReviewToReviewer } from '@/app/coordinator/actions'

const release = ['release_document', { p_document_id: 'doc-1' }]

beforeEach(() => { db.releaseError = null; db.manages = true; db.calls = [] })

describe('releasing a book from the old coordinator page', () => {
  it('releases through the database function, not a direct update', async () => {
    await releaseDocument('doc-1')
    expect(db.calls).toEqual([release])
  })

  it('assigns the reviewers, then releases', async () => {
    await assignAndReleaseDocument('doc-1', ['reviewer-1'])
    expect(db.calls).toEqual([['assign', 'doc-1', ['reviewer-1']], release])
  })

  it('fails when the database refuses, instead of reporting success', async () => {
    db.releaseError = new Error('refused')
    await expect(releaseDocument('doc-1')).rejects.toThrow('refused')
    await expect(assignAndReleaseDocument('doc-1', [])).rejects.toThrow('refused')
  })
})

describe('someone who does not manage the book', () => {
  it('is refused before anything is written', async () => {
    db.manages = false
    await expect(assignAndReleaseDocument('doc-1', ['reviewer-1'])).rejects.toThrow('organization')
    await expect(approveReview('review-1')).rejects.toThrow('organization')
    await expect(returnReviewToReviewer('review-1', 'Add sources.')).rejects.toThrow('organization')
    expect(db.calls).toEqual([])
  })
})
