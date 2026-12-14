import { describe, expect, it } from 'vitest'
import {
  compensationSummary, daysUntil, formatDay, initials, localToday, pageLabel, pagesSummary,
} from '@/app/coordinator/components/coordinatorFormat'

describe('coordinator UI format helpers', () => {
  it('reads calendar days as local dates, never shifting a day', () => {
    expect(formatDay('2026-12-11')).toBe('Dec 11, 2026')
    expect(formatDay(null)).toBe('—')
  })

  it('counts days until a due date, negative when late', () => {
    const now = new Date(2026, 11, 1, 18, 0)
    expect(daysUntil('2026-12-11', now)).toBe(10)
    expect(daysUntil('2026-12-01', now)).toBe(0)
    expect(daysUntil('2026-11-29', now)).toBe(-2)
  })

  it('reads today from the local clock, also late in the evening', () => {
    expect(localToday(new Date(2026, 11, 1, 23, 30))).toBe('2026-12-01')
    expect(localToday(new Date(2026, 0, 5, 0, 10))).toBe('2026-01-05')
  })

  it('makes initials without titles', () => {
    expect(initials('Dr. Patel')).toBe('P')
    expect(initials('Ana Ruiz')).toBe('AR')
  })

  it('labels pages by title, else host and path', () => {
    expect(pageLabel({ url: 'https://openstax.org/books/bio/pages/1-intro', title: 'Introduction' })).toBe('Introduction')
    expect(pageLabel({ url: 'https://openstax.org/books/bio/pages/1-intro/', title: null })).toBe('openstax.org/books/bio/pages/1-intro')
    expect(pageLabel({ url: 'not a url', title: null })).toBe('not a url')
  })

  it('summarises page scope', () => {
    expect(pagesSummary(null, 8)).toBe('Whole book')
    expect(pagesSummary([{ url: 'a', title: null }, { url: 'b', title: null }], 8)).toBe('2 of 8 pages')
  })

  it('summarises payment and the home approval', () => {
    expect(compensationSummary(null)).toBeNull()
    expect(compensationSummary({ paidBy: 'unpaid', homeApproval: null })).toBe('Unpaid')
    expect(compensationSummary({ paidBy: 'home_institution', homeApproval: null })).toContain('approval not confirmed')
    expect(compensationSummary({
      paidBy: 'home_institution',
      homeApproval: { confirmedAt: '2026-11-19T15:00:00Z', confirmedByName: 'Jordan Lee' },
    })).toContain('confirmed by Jordan Lee')
  })
})
