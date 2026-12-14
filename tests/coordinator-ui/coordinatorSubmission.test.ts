import { describe, expect, it } from 'vitest'
import { authorEmailProblem, draftScope } from '@/app/author/components/coordinatorSubmission'

describe('submitting a book for an author', () => {
  it('refuses a missing or broken author email before the book is saved', () => {
    expect(authorEmailProblem('  ')).toBe('Author email is required.')
    expect(authorEmailProblem('foo')).toBe('Enter a valid email.')
    expect(authorEmailProblem('foo@college')).toBe('Enter a valid email.')
    expect(authorEmailProblem(' alex.moore@college.edu ')).toBeNull()
  })

  it('keeps a public draft in the coordinator\'s own college', () => {
    expect(draftScope(['public'], true)).toBe('organization')
  })

  it('leaves an author\'s own drafts as they were saved', () => {
    expect(draftScope(['public'], false)).toBe('public')
    expect(draftScope(['organization'], false)).toBe('organization')
    expect(draftScope(null, false)).toBe('organization')
  })
})
