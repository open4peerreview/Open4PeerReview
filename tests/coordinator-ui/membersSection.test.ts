import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MembersSection } from '@/app/coordinator/components/MembersSection'

const { load } = vi.hoisted(() => ({ load: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/supabase/queries', () => ({ getCoordinatorDashboardData: load }))

const member = {
  id: 'u1', display_name: 'Sam Park', email: 'sam@example.test', roles: ['author', 'reviewer'], reviewer_type: 'peer_reviewer',
  expertise_tags: [], rubric_specializations: ['r1', 'r2', 'r3', 'r4'], created_at: '2026-10-02T12:00:00Z',
}
const data = {
  institution: 'College A',
  members: [member],
  memberDocs: [
    { source_url: 'https://openstax.org/a', platform: 'OpenStax', author_id: 'u1', created_at: '2026-10-03T12:00:00Z' },
    { source_url: 'https://openstax.org/b', platform: 'OpenStax', author_id: 'u1', created_at: '2026-10-05T12:00:00Z' },
  ],
  rubrics: [{ id: 'r1', title: 'Copyright' }],
}
const html = async (...args: Parameters<typeof MembersSection>) => renderToStaticMarkup(await MembersSection(...args))

describe('MembersSection', () => {
  beforeEach(() => { load.mockReset(); load.mockResolvedValue(data) })

  it('shows members with names for roles and rubrics, and how many more', async () => {
    const out = await html()
    for (const text of ['Sam Park', 'Reviewer', 'Peer reviewer', 'Copyright', '+1 more']) expect(out).toContain(text)
  })

  it('counts submissions per site, and shows only the sites when asked', async () => {
    const out = await html({ sections: ['domains'] })
    expect(out).toMatch(/openstax\.org.*>2</)
    expect(out).toContain('Oct 5, 2026')
    expect(out).not.toContain('sam@example.test')
  })

  it('says so when there is nothing to list', async () => {
    load.mockResolvedValue({ ...data, members: [], memberDocs: [] })
    const out = await html()
    expect(out).toContain('No other members at College A yet.')
    expect(out).toContain('No links submitted yet.')
  })

  it('uses the design tokens, not fixed palette colors', async () => {
    expect(await html()).not.toMatch(/(slate|blue|violet)-\d|bg-white/)
  })
})
