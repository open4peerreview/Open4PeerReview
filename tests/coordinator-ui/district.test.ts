import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createMockApi } from '@/lib/coordinator/mock'
import { createFixtures } from '@/lib/coordinator/mock/fixtures'
import { DistrictAccess } from '@/app/coordinator/components/DistrictAccess'
import { DistrictColleges } from '@/app/coordinator/components/DistrictColleges'
import { viewFor } from '@/app/coordinator/components/dashboardView'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/app/coordinator/contract-actions', () => ({ grantAccess: vi.fn(), revokeAccess: vi.fn() }))

const api = (userId: string) => createMockApi({ db: createFixtures(), userId })
const colleges = async (a: ReturnType<typeof api>) => renderToStaticMarkup(createElement(DistrictColleges, {
  overview: await a.getDistrictOverview(), collegeHref: c => `/coordinator?college=${c.id}`,
}))

describe('which page a person starts on', () => {
  it('opens All colleges for a district account, unless the link names something', () => {
    expect(viewFor('district', {})).toBe('all')
    expect(viewFor('district', { college: 'college-b' })).toBe('books')
    expect(viewFor('district', { tab: 'closed' })).toBe('books')
    expect(viewFor('district', { view: 'access', college: 'college-b' })).toBe('access')
  })

  it('never opens a district page for a coordinator', () => {
    expect(viewFor('coordinator', {})).toBe('books')
    expect(viewFor('coordinator', { view: 'all' })).toBe('books')
    expect(viewFor('coordinator', { view: 'access' })).toBe('books')
    expect(viewFor('coordinator', { view: 'members' })).toBe('members')
  })
})

describe('All colleges', () => {
  it('links every college of the district and none outside it', async () => {
    const html = await colleges(api('dana'))
    expect(html).toContain('/coordinator?college=college-a')
    expect(html).toContain('/coordinator?college=college-b')
    expect(html).not.toContain('college-x')
  })

  it('says when a college has no coordinator', async () => {
    const dana = api('dana')
    expect(await colleges(dana)).not.toContain('No coordinator')
    await dana.revokeAccess('g-casey')
    expect(await colleges(dana)).toContain('No coordinator')
  })

  it('shows a coordinator only the refusal', async () => {
    const html = await colleges(api('jordan'))
    expect(html).toContain('could not be loaded')
    expect(html).not.toContain('college-a')
  })
})

describe('Access', () => {
  it('offers Remove for others, never for yourself', async () => {
    const html = renderToStaticMarkup(createElement(DistrictAccess, { overview: await api('dana').getDistrictOverview(), meId: 'dana' }))
    expect(html).toMatch(/aria-label="Remove Jordan Lee from College A"/)
    expect(html).not.toMatch(/aria-label="Remove Dana/)
  })
})
