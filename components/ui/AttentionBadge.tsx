'use client'

import type { AttentionReason } from '@/lib/coordinator/types'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

/**
 * Why something needs the coordinator now. Each reason has its own tone, so
 * "Overdue" reads as more urgent than "To screen" instead of every flag being red.
 */
const REASONS: Record<AttentionReason, { label: string; tone: string; activeTone: string }> = {
  to_accept:  { label: 'To accept',      tone: 'bg-secondary-container/50 text-on-secondary-container border-secondary/40', activeTone: 'bg-secondary text-on-primary border-secondary' },
  unassigned: { label: 'Needs reviewer', tone: 'bg-secondary-container/50 text-on-secondary-container border-secondary/40', activeTone: 'bg-secondary text-on-primary border-secondary' },
  to_screen:  { label: 'To screen',      tone: 'bg-status-review-submitted-bg text-status-review-submitted-text border-status-review-submitted-text/30', activeTone: 'bg-status-review-submitted-text text-on-primary border-status-review-submitted-text' },
  overdue:    { label: 'Overdue',        tone: 'bg-error-container text-on-error-container border-error/30',               activeTone: 'bg-error text-on-error border-error' },
  inactive:   { label: 'Inactive',       tone: 'bg-surface-container-high text-text-secondary border-border',              activeTone: 'bg-text-secondary text-on-primary border-text-secondary' },
}

export const ATTENTION_LABELS: Record<AttentionReason, string> =
  Object.fromEntries(Object.entries(REASONS).map(([k, v]) => [k, v.label])) as Record<AttentionReason, string>

/** Order to show reasons in: most urgent first. */
export const ATTENTION_ORDER: AttentionReason[] = ['overdue', 'to_screen', 'to_accept', 'unassigned', 'inactive']

export interface AttentionBadgeProps {
  reason: AttentionReason
  /** With onClick it becomes a filter toggle. */
  onClick?: () => void
  pressed?: boolean
  count?: number
  className?: string
}

export function AttentionBadge({ reason, onClick, pressed = false, count, className }: AttentionBadgeProps) {
  const r = REASONS[reason]
  const classes = cx(
    'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-label-sm font-label font-semibold whitespace-nowrap',
    onClick && pressed ? r.activeTone : r.tone,
    onClick && 'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 hover:border-border-strong',
    className,
  )
  const content = (
    <>
      {reason === 'overdue' && (
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" className="h-3 w-3">
          <circle cx="6" cy="6" r="4.5" /><path d="M6 3.5V6l1.5 1" />
        </svg>
      )}
      {r.label}
      {count !== undefined && <span className="opacity-80">{count}</span>}
    </>
  )
  if (!onClick) return <span className={classes}>{content}</span>
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={classes}>
      {content}
    </button>
  )
}

export default AttentionBadge
