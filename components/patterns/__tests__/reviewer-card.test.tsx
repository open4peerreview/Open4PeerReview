import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReviewerCard, type RubricProgress } from '../ReviewerCard'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const render = (rubric: Partial<RubricProgress>) => renderToStaticMarkup(
  <ReviewerCard
    id="doc" title="Open Biology" platform="OpenStax" authorName="Author" discipline="" ccLicense="" description=""
    claimedAt="2026-12-01T00:00:00Z" hasGeneralComment={false} sourceUrl={null} courseAccessCode={null} defaultRubricId="r1"
    rubrics={[{ rubricId: 'r1', rubricTitle: 'Accessibility', ratedCount: 0, totalCount: 8, reviewId: 'rev-1', status: 'in_progress', ...rubric }]}
  />,
)

describe('reviewer card status', () => {
  it('says Start review after accepting, until something is rated', () => {
    expect(render({})).toContain('Start review')
    expect(render({ ratedCount: 1 })).toContain('Continue review')
  })

  it('still opens a submitted review that can no longer be edited', () => {
    const html = render({ status: 'submitted', canEdit: false })
    expect(html).toContain('View review')
    expect(html).toContain('/review?document=doc&amp;review=rev-1')
  })

  it('says Continue review when the contract reports started work', () => {
    expect(render({ started: true })).toContain('Continue review')
  })
})
