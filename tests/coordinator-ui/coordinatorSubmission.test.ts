import { describe, expect, it } from 'vitest'
import { authorEmailProblem } from '@/app/author/components/coordinatorSubmission'

describe('submitting a book for an author', () => {
  it('refuses a missing or broken author email before the book is saved', () => {
    expect(authorEmailProblem('  ')).toBe('Author email is required.')
    expect(authorEmailProblem('foo')).toBe('Enter a valid email.')
    expect(authorEmailProblem('foo@college')).toBe('Enter a valid email.')
    expect(authorEmailProblem(' alex.moore@college.edu ')).toBeNull()
  })
})
