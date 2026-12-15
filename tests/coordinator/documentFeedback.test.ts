import { describe, expect, it } from 'vitest'
import { getDocumentFeedback } from '@/lib/supabase/queries'

const doc = { id: 'd1', author_id: 'author', submission_scope: ['organization'], document_rubrics: [] }
const reviews = [
  { id: 'approved', status: 'submitted', reviewer_id: 'reviewer', coordinator_approval: 'approved', review_rubric_submissions: [] },
  { id: 'pending', status: 'submitted', reviewer_id: 'gone', coordinator_approval: 'pending', review_rubric_submissions: [] },
]

/** Answers every query with fixed rows, and the access rule with `manages`. */
function client(userId: string, manages: boolean) {
  const rows: Record<string, unknown> = { documents: doc, reviews }
  return {
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    rpc: async (name: string, args: { p_document_id: string }) => name === 'person_names'
      ? { data: [{ id: 'reviewer', display_name: 'Rae', reviewer_type: null }], error: null }
      : ({ data: name === 'is_org_coordinator_for_document' && args.p_document_id === 'd1' && manages, error: null }),
    from: (table: string) => {
      const query: Record<string, unknown> = {
        then: (resolve: (value: unknown) => void) => resolve({ data: rows[table] ?? [], count: 0, error: null }),
      }
      for (const step of ['select', 'eq', 'order', 'single']) query[step] = () => query
      return query
    },
  } as unknown as Parameters<typeof getDocumentFeedback>[0]
}

describe('getDocumentFeedback', () => {
  it('lets a coordinator the database accepts see pending reviews, whatever their college name is', async () => {
    const data = await getDocumentFeedback(client('coordinator', true), 'd1')
    expect(data.isCoordinator).toBe(true)
    expect(data.reviews.map(r => r.id)).toEqual(['approved', 'pending'])
    expect(data.reviews.map(r => r.reviewer?.display_name)).toEqual(['Rae', undefined])
  })

  it('shows the author only approved reviews', async () => {
    const data = await getDocumentFeedback(client('author', false), 'd1')
    expect(data.reviews.map(r => r.id)).toEqual(['approved'])
  })

  it('refuses anyone else', async () => {
    await expect(getDocumentFeedback(client('someone', false), 'd1')).rejects.toThrow('Not authorised')
  })
})
