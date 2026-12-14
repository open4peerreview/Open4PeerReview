import { describe, expect, it } from 'vitest'
import { compareCards, type SortOrder } from '@/app/reviewer/components/cardOrder'

const cards = [
  { title: 'Old', date: '2026-10-01T00:00:00Z' }, { title: 'Unknown', date: '' }, { title: 'New', date: '2026-12-01T00:00:00Z' },
]
const titles = (order: SortOrder) => [...cards].sort((a, b) => compareCards(a, b, order)).map(c => c.title)

describe('sorting reviewer cards', () => {
  it('puts a card without a date last and still orders the others', () => {
    expect(titles('recent')).toEqual(['New', 'Old', 'Unknown'])
    expect(titles('oldest')).toEqual(['Old', 'New', 'Unknown'])
  })

  it('sorts by title', () => expect(titles('az')).toEqual(['New', 'Old', 'Unknown']))
})
