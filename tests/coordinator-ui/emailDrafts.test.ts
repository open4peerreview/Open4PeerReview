import { describe, expect, it } from 'vitest'
import type { Assignment, Book, BookRubric } from '@/lib/coordinator/types'
import { checkInDraft, greetingName, reminderDraft } from '@/app/coordinator/components/emailDrafts'

// Only the fields the drafts read.
const book = { title: 'Open Biology', pages: [] } as unknown as Book
const rubric = { rubricTitle: 'Copyright Review' } as unknown as BookRubric
const assignment = (dueAt: string | null, name = 'Ben Okoro') =>
  ({ reviewer: { userId: 'ben', name, email: 'ben@example.test', institution: null }, pages: null, dueAt }) as unknown as Assignment

describe('reminder email', () => {
  it('does not call a review overdue on the evening of its due date', () => {
    const eveningOfDueDay = new Date(2026, 11, 12, 23, 30) // local time, already the next day in UTC west of Greenwich
    const draft = reminderDraft({ origin: 'https://example.test' }, book, rubric, assignment('2026-12-12'), eveningOfDueDay)
    expect(draft.body).toContain('is due on Dec 12, 2026')
    expect(draft.body).not.toContain('was Dec 12')
  })

  it('calls it overdue from the next local day', () => {
    const nextMorning = new Date(2026, 11, 13, 8, 0)
    const draft = reminderDraft({ origin: 'https://example.test' }, book, rubric, assignment('2026-12-12'), nextMorning)
    expect(draft.body).toContain('was Dec 12, 2026')
  })
})

describe('email greeting', () => {
  it('never greets by the title alone', () => {
    expect(greetingName('Dr. Patel')).toBe('Dr. Patel')
    expect(greetingName('Prof Kim Novak')).toBe('Prof Kim Novak')
    expect(greetingName('Ana Ruiz')).toBe('Ana')
    const draft = checkInDraft({ origin: 'https://example.test' }, book, rubric, assignment(null, 'Dr. Patel'))
    expect(draft.body.startsWith('Hello Dr. Patel,')).toBe(true)
  })
})
