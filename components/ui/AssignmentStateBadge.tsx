import type { AssignmentState } from '@/lib/coordinator/types'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

/**
 * One reviewer's state on one rubric. StatusBadge covers the rubric as a whole;
 * this covers each person under it. Colors reuse the pipeline status tokens.
 */
const STATES: Record<AssignmentState, { label: string; bg: string; text: string; ended?: boolean }> = {
  awaiting_acceptance: { label: 'Awaiting reply',  bg: 'var(--color-status-assigned-bg)',          text: 'var(--color-status-assigned-text)' },
  not_started:         { label: 'Not started',     bg: 'var(--color-status-not-started-bg)',       text: 'var(--color-status-not-started-text)' },
  in_progress:         { label: 'In progress',     bg: 'var(--color-status-in-progress-bg)',       text: 'var(--color-status-in-progress-text)' },
  returned:            { label: 'Returned',        bg: 'var(--color-error-container)',             text: 'var(--color-on-error-container)' },
  submitted:           { label: 'Ready to screen', bg: 'var(--color-status-review-submitted-bg)',  text: 'var(--color-status-review-submitted-text)' },
  released:            { label: 'Released',        bg: 'var(--color-status-feedback-ready-bg)',    text: 'var(--color-status-feedback-ready-text)' },
  declined:            { label: 'Declined',        bg: 'var(--color-status-draft-bg)',             text: 'var(--color-text-muted)', ended: true },
  removed:             { label: 'Removed',         bg: 'var(--color-status-draft-bg)',             text: 'var(--color-text-muted)', ended: true },
  cancelled:           { label: 'Cancelled',       bg: 'var(--color-status-draft-bg)',             text: 'var(--color-text-muted)', ended: true },
}

export const ASSIGNMENT_STATE_LABELS: Record<AssignmentState, string> =
  Object.fromEntries(Object.entries(STATES).map(([k, v]) => [k, v.label])) as Record<AssignmentState, string>

export interface AssignmentStateBadgeProps {
  state: AssignmentState
  size?: 'default' | 'compact'
  className?: string
}

export function AssignmentStateBadge({ state, size = 'default', className }: AssignmentStateBadgeProps) {
  const s = STATES[state]
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-md font-label font-semibold uppercase tracking-widest text-label-sm whitespace-nowrap',
        size === 'compact' ? 'gap-1 px-1.5 py-0.5' : 'gap-1.5 px-2.5 py-0.5',
        className,
      )}
      style={{ backgroundColor: s.bg, color: s.text }}
    >
      {s.ended ? (
        <span aria-hidden="true" className={cx('rounded-full border border-current opacity-70', size === 'compact' ? 'h-1 w-1' : 'h-1.5 w-1.5')} />
      ) : (
        <span aria-hidden="true" className={cx('rounded-full bg-current opacity-70', size === 'compact' ? 'h-1 w-1' : 'h-1.5 w-1.5')} />
      )}
      {s.label}
    </span>
  )
}

export default AssignmentStateBadge
