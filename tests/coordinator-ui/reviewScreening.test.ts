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

describe('who can reach a review', () => {
  it('hides a book of another college, by review id and by assignment id', async () => {
    const books = await booksOf('jordan')
    expect(findReview(books, 'doc-other', 'review-as-other', null)).toBeNull()
    expect(findReview(books, 'doc-other', null, 'as-other')).toBeNull()
  })

  it('refuses the other college itself, and shows its review to a district account', async () => {
    await expect(booksOf('jordan', 'college-b')).rejects.toThrow()
    expect(findReview(await booksOf('dana', 'college-b'), 'doc-other', null, 'as-other')).not.toBeNull()
  })

  it('hides a review that belongs to another book', async () => {
    expect(findReview(await booksOf('jordan'), 'doc-ready', 'review-as-submitted', 'as-submitted')).toBeNull()
  })

  it('never opens the content of removed work', async () => {
    const removed = findReview(await booksOf('jordan'), 'doc-invited', null, 'as-removed')
    expect(removed?.assignment.state).toBe('removed')
    expect(readableReviewId(removed!.assignment)).toBeNull()
  })
})
