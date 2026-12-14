// Display helpers shared by the coordinator UI components. Pure functions, no data access.
import type { Compensation, IsoDateTime, IsoDay, Page, Payer } from '@/lib/coordinator/types'

/** Calendar days are parsed as local dates, so "2026-12-11" never shows as Dec 10. */
export function parseDay(day: IsoDay): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function formatDay(day: IsoDay | null, empty = '—'): string {
  if (!day) return empty
  return parseDay(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatShortDay(day: IsoDay | null, empty = '—'): string {
  if (!day) return empty
  return parseDay(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function formatDateTime(at: IsoDateTime | null, empty = '—'): string {
  if (!at) return empty
  return new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function formatDate(at: IsoDateTime | null, empty = '—'): string {
  if (!at) return empty
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** "3 days ago", "today". `now` is injectable so previews and tests are stable. */
export function formatRelative(at: IsoDateTime | null, now: Date = new Date(), empty = 'No activity yet'): string {
  if (!at) return empty
  const days = Math.floor((now.getTime() - new Date(at).getTime()) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return formatDate(at)
}

/** Days until a due date; negative when overdue. */
/** Today as a calendar day where the person is, not in UTC. */
export function localToday(now: Date = new Date()): IsoDay {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

export function daysUntil(day: IsoDay, now: Date = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((parseDay(day).getTime() - today.getTime()) / 86_400_000)
}

export function initials(name: string): string {
  const parts = name.replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '').trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

export function pageLabel(page: Page): string {
  if (page.title) return page.title
  try {
    const u = new URL(page.url)
    const path = u.pathname.replace(/\/$/, '')
    return path ? `${u.hostname}${path}` : u.hostname
  } catch {
    return page.url
  }
}

/** "Whole book", "1 page", "3 of 8 pages". */
export function pagesSummary(pages: Page[] | null, total: number): string {
  if (!pages) return 'Whole book'
  if (total > 0) return `${pages.length} of ${total} pages`
  return pages.length === 1 ? '1 page' : `${pages.length} pages`
}

export const PAYER_LABELS: Record<Payer, string> = {
  home_institution: 'Their home college',
  managing_institution: 'Your college',
  unpaid: 'Unpaid',
}

export function compensationSummary(c: Compensation | null): string | null {
  if (!c) return null
  const base = `Paid by ${PAYER_LABELS[c.paidBy].toLowerCase()}`
  if (c.paidBy === 'home_institution') {
    return c.homeApproval
      ? `${base} · approval confirmed by ${c.homeApproval.confirmedByName}`
      : `${base} · approval not confirmed`
  }
  return c.paidBy === 'unpaid' ? 'Unpaid' : base
}
