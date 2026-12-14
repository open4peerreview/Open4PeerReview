import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getDocumentFeedback } from '@/lib/supabase/queries'
import { loadReviewContent } from '@/app/coordinator/review/[documentId]/loadReviewContent'

vi.mock('@/lib/supabase/queries', () => ({ getDocumentFeedback: vi.fn(), getSignedUrl: vi.fn() }))

const supabase = {} as Parameters<typeof loadReviewContent>[0]
const feedback = (over: object = {}) => ({
  document: { id: 'doc', title: 'Open Biology', file_type: 'html', storage_path: null },
  reviews: [{ id: 'r1' }, { id: 'r2' }], allRubrics: [], isCoordinator: true, ...over,
}) as unknown as Awaited<ReturnType<typeof getDocumentFeedback>>

beforeEach(() => vi.mocked(getDocumentFeedback).mockReset())

describe('loading one review', () => {
  it('loads it when the author belongs to another college than the coordinator', async () => {
    vi.mocked(getDocumentFeedback).mockResolvedValue(feedback({ isCoordinator: false }))
    const content = await loadReviewContent(supabase, 'doc', 'r1')
    expect(content?.reviews.map(r => r.id)).toEqual(['r1'])
  })
})

describe('when the review cannot be loaded', () => {
  it('reports a failure, both on an error and when the review is missing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getDocumentFeedback).mockRejectedValueOnce(new Error('timeout'))
    expect(await loadReviewContent(supabase, 'doc', 'r1')).toBeNull()
    vi.mocked(getDocumentFeedback).mockResolvedValueOnce(feedback())
    expect(await loadReviewContent(supabase, 'doc', 'not-there')).toBeNull()
    log.mockRestore()
  })
})
