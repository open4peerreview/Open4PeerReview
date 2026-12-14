import { describe, expect, it } from 'vitest'
import { createMockApi } from '@/lib/coordinator/mock'
import { createFixtures } from '@/lib/coordinator/mock/fixtures'
import { ASSIGNMENT_STATES, type Assignment } from '@/lib/coordinator/types'
import { findReview, readableReviewId } from '@/app/coordinator/review/[documentId]/reviewAccess'

async function booksOf(userId: string, college?: string) {
  const result = await createMockApi({ db: createFixtures(), userId }).getDashboard(college)
  if (!result.ok) throw new Error(result.error.message)
  return result.data.books
}

describe('finding the review to screen', () => {
  it('shows the assignment in the link when the review id belongs to another one', async () => {
    const found = findReview(await booksOf('jordan'), 'doc-active', 'review-as-submitted', 'as-cross')
    expect(found?.assignment.assignmentId).toBe('as-cross')
  })

  it('finds the work by review id when the link has no assignment', async () => {
    const found = findReview(await booksOf('jordan'), 'doc-active', 'review-as-submitted', null)
    expect(found?.assignment.assignmentId).toBe('as-submitted')
  })
})

describe('reading the review', () => {
  it('opens only submitted and released reviews, even if a draft carries a review id', () => {
    const readable = ASSIGNMENT_STATES.filter(state => readableReviewId({ state, reviewId: 'r1' } as Assignment) !== null)
    expect(readable).toEqual(['submitted', 'released'])
  })
})
