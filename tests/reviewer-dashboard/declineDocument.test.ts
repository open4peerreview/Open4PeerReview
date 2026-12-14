import { beforeEach, describe, expect, it, vi } from 'vitest'

// What the database answers: the decline itself, and the reviewer's assignments still active after it.
const db = vi.hoisted(() => ({
  declineError: null as Error | null,
  stillActive: [] as { id: string }[],
  writes: [] as string[],
  mustBeEmpty: [] as string[],
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'reviewer-1' } } }) },
    from: (table: string) => {
      const query = {
        upsert: async () => { db.writes.push(table); return { error: db.declineError } },
        select: () => query,
        eq: () => query,
        is: (column: string) => { db.mustBeEmpty.push(column); return query },
        then: (done: (answer: unknown) => unknown) => Promise.resolve({ data: db.stillActive, error: null }).then(done),
      }
      return query
    },
  }),
}))

import { declineDocument } from '@/app/coordinator/actions'

beforeEach(() => { db.declineError = null; db.stillActive = []; db.writes = []; db.mustBeEmpty = [] })

describe('declining an assigned review', () => {
  it('succeeds when the assignment is no longer active', async () => {
    await expect(declineDocument('doc-1', 'No time')).resolves.toBeUndefined()
  })

  it('fails when the assignment is still active, instead of saying it was declined', async () => {
    db.stillActive = [{ id: 'assignment-1' }]
    await expect(declineDocument('doc-1', 'No time')).rejects.toThrow('not saved')
  })

  it('does not count removed or cancelled assignments as active', async () => {
    await declineDocument('doc-1', 'No time')
    expect(db.mustBeEmpty).toEqual(['declined_at', 'removed_at', 'cancelled_at'])
  })

  it('fails when the database refuses the decline', async () => {
    db.declineError = new Error('already started')
    await expect(declineDocument('doc-1', 'No time')).rejects.toThrow('already started')
  })

  it('writes only the decline: reviewers cannot write assignments, reviews or documents', async () => {
    await declineDocument('doc-1', 'No time')
    expect(db.writes).toEqual(['review_declines'])
  })
})
