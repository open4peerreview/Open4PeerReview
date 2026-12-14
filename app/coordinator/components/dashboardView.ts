import type { Dashboard } from '@/lib/coordinator/types'

/** The pages of the coordinator dashboard, as `?view=` in the URL. */
export const VIEWS = ['all', 'books', 'members', 'access'] as const
export type DashboardView = (typeof VIEWS)[number]

/** All colleges and Access are for district accounts only (ST-19, ST-21). */
export function isDistrictView(view: DashboardView) {
  return view === 'all' || view === 'access'
}

/**
 * The page to open. A district account that opened no college, tab or book starts
 * on All colleges; everyone else starts on their books. A view the person may not
 * see falls back to the books.
 */
export function viewFor(access: Dashboard['access'], url: { view?: string | null; college?: string | null; tab?: string | null; book?: string | null }): DashboardView {
  const asked = VIEWS.find(v => v === url.view)
  if (asked) return isDistrictView(asked) && access !== 'district' ? 'books' : asked
  return access === 'district' && !url.college && !url.tab && !url.book ? 'all' : 'books'
}
