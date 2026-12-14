import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createMockApi } from '@/lib/coordinator/mock'
import { createFixtures } from '@/lib/coordinator/mock/fixtures'
import type { Assignment } from '@/lib/coordinator/types'
import { ReviewDecisionClient, type ContentStatus } from '@/app/coordinator/review/[documentId]/ReviewDecisionClient'
import { findReview } from '@/app/coordinator/review/[documentId]/reviewAccess'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/coordinator/contract-actions', () => ({ approveReview: vi.fn(), returnReview: vi.fn() }))

async function render(contentStatus: ContentStatus, change: Partial<Assignment> = {}) {
  const result = await createMockApi({ db: createFixtures(), userId: 'jordan' }).getDashboard()
  if (!result.ok) throw new Error(result.error.message)
  const { book, rubric, assignment } = findReview(result.data.books, 'doc-active', null, 'as-submitted')!
  return renderToStaticMarkup(createElement(ReviewDecisionClient, { book, rubric, assignment: { ...assignment, ...change }, contentStatus }))
}

describe('deciding on a review', () => {
  it('offers no decision while the review could not be loaded', async () => {
    const html = await render('failed')
    expect(html).toContain('could not be loaded')
    expect(html).toContain('Try again')
    expect(html).not.toContain('Release to author')
    expect(html).not.toContain('Send back to reviewer')
  })

  it('offers both decisions once the review is readable', async () => {
    const html = await render('ready')
    expect(html).toContain('Release to author')
    expect(html).toContain('Send back to reviewer')
  })

  it('describes unfinished work in words, without a status code or an empty date', async () => {
    const html = await render('withheld', { state: 'in_progress', reviewId: null })
    expect(html).toContain('is still working on this review')
    expect(html).not.toContain('in_progress')
    expect(html).not.toContain(' on —')
  })
})
