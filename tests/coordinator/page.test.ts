import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readPage } from '../../lib/coordinator/real/page'
import { fetchAndSnapshot } from '../../lib/snapshot-utils'

vi.mock('../../lib/snapshot-utils', () => ({ fetchAndSnapshot: vi.fn() }))
const fetched = vi.mocked(fetchAndSnapshot)
const supabase = {
  auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { institution: 'Test College' } }) }) }) }),
} as unknown as Parameters<typeof readPage>[0]
const stored = (html = '') => ({ fingerprint: 'f', storagePath: 'f.html', html })

beforeEach(() => fetched.mockReset())

describe('readPage', () => {
  it('names the platform as the submission form does', async () => {
    fetched.mockResolvedValue(stored())
    expect(await readPage(supabase, 'https://openstax.org/books/x')).toEqual({ platform: 'OpenStax', fingerprint: 'f' })
    fetched.mockResolvedValue(stored('<meta name="generator" content="Pressbooks 6">'))
    expect(await readPage(supabase, 'https://books.example.org/x')).toEqual({ platform: 'Pressbooks (Test College)', fingerprint: 'f' })
  })
  it('takes no snapshot of OLI Torus, and never fetches a private address', async () => {
    expect(await readPage(supabase, 'https://proton.oli.cmu.edu/sections/x')).toEqual({ platform: 'OLI Torus', fingerprint: null })
    expect(await readPage(supabase, 'https://localhost/x')).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })
  it('gives nothing when the page cannot be read', async () => {
    fetched.mockResolvedValue({ error: 'no', status: 502 })
    expect(await readPage(supabase, 'https://books.example.org/x')).toBeNull()
  })
})
