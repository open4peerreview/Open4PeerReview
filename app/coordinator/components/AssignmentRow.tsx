'use client'

import type { ReactNode } from 'react'
import type { Assignment, Institution } from '@/lib/coordinator/types'
import { AssignmentStateBadge } from '@/components/ui/AssignmentStateBadge'
import { AttentionBadge, ATTENTION_ORDER } from '@/components/ui/AttentionBadge'
import { Button } from '@/components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/DropdownMenu'
import { ReviewProgress } from './ReviewProgress'
import {
  compensationSummary, daysUntil, formatDate, formatDay, formatShortDay, initials, pageLabel, pagesSummary,
} from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export type AssignmentAction = 'review' | 'check_in' | 'remind' | 'reassign' | 'change_date' | 'remove'

const ACTION_LABELS: Record<AssignmentAction, string> = {
  review: 'Review report',
  check_in: 'Check in',
  remind: 'Send reminder',
  reassign: 'Reassign',
  change_date: 'Change due date',
  remove: 'Remove',
}

/**
 * Which actions fit each state, most useful first. The backend still decides:
 * a button shown here can come back with CONFLICT, and the caller shows it.
 */
const ACTIONS_BY_STATE: Record<Assignment['state'], AssignmentAction[]> = {
  awaiting_acceptance: ['remind', 'change_date', 'remove'],
  not_started: ['check_in', 'change_date', 'reassign', 'remove'],
  in_progress: ['check_in', 'remind', 'change_date', 'reassign'],
  returned: ['check_in', 'change_date', 'reassign'],
  submitted: ['review'],
  released: ['review'],
  declined: [],
  removed: [],
  cancelled: [],
}

export interface AssignmentRowProps {
  assignment: Assignment
  /** The college managing the book, to flag reviewers from elsewhere. */
  managingInstitution: Institution
  /** Total pages of the book, for "3 of 8 pages". 0 when pages cannot be chosen. */
  bookPageCount: number
  onAction?: (action: AssignmentAction, assignment: Assignment) => void
  /** The action that is running; its button shows a spinner and the rest are disabled. */
  busyAction?: AssignmentAction | null
  /** A closed book: everything readable, no actions. */
  readOnly?: boolean
  /** Which of the state's actions to offer. Default: all. Parts of #39 wire them one at a time. */
  available?: AssignmentAction[]
  now?: Date
  className?: string
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">{label}</dt>
      <dd className="mt-0.5 text-body-sm text-text-primary">{children}</dd>
    </div>
  )
}

function TrainingItem({ label, on }: { label: string; on: string | null }) {
  return (
    <span className={cx('inline-flex items-center gap-1', on ? 'text-text-secondary' : 'text-text-muted')}>
      <span
        aria-hidden="true"
        className={cx('inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border', on ? 'border-success bg-success text-on-primary' : 'border-border')}
      >
        {on && (
          <svg viewBox="0 0 12 12" fill="none" className="h-2.5 w-2.5"><path d="M2.5 6.2l2.2 2.3 4.8-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        )}
      </span>
      {label} {on ? formatShortDay(on) : 'not recorded'}
    </span>
  )
}

export function AssignmentRow({
  assignment: a, managingInstitution, bookPageCount, onAction, busyAction = null, readOnly = false, available, now, className,
}: AssignmentRowProps) {
  const ended = ['declined', 'removed', 'cancelled'].includes(a.state)
  // A closed book keeps no actions, but reading a released report is not one (ST-12).
  const actions = ACTIONS_BY_STATE[a.state]
    .filter(x => !available || available.includes(x))
    .filter(x => !readOnly || (x === 'review' && a.state === 'released'))
  const [primary, secondary, ...more] = actions
  const otherCollege = a.creditInstitution === null || a.creditInstitution.id !== managingInstitution.id
  const noAccount = a.reviewer.userId === null
  const payment = compensationSummary(a.compensation)
  const due = a.dueAt ? daysUntil(a.dueAt, now) : null
  const showProgress = !ended && a.state !== 'awaiting_acceptance' && a.state !== 'released'

  const button = (action: AssignmentAction, variant: 'primary' | 'secondary') => (
    <Button
      key={action}
      size="sm"
      variant={variant}
      loading={busyAction === action}
      disabled={busyAction !== null && busyAction !== action}
      onClick={() => onAction?.(action, a)}
    >
      {action === 'review' && a.state === 'released' ? 'View report' : ACTION_LABELS[action]}
    </Button>
  )

  return (
    <article
      className={cx(
        'rounded-md border bg-surface-card p-4',
        a.attention.includes('overdue') ? 'border-error/40' : 'border-border',
        ended && 'bg-surface-container-low',
        className,
      )}
      aria-label={`${a.reviewer.name}, ${a.state.replace('_', ' ')}`}
    >
      {/* Who, state, actions */}
      <div className="flex flex-wrap items-start gap-3">
        <span
          aria-hidden="true"
          className={cx(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-label-md font-label font-semibold',
            ended ? 'bg-surface-container-high text-text-muted' : 'bg-primary text-on-primary',
          )}
        >
          {initials(a.reviewer.name)}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className={cx('text-body-md font-semibold', ended ? 'text-text-secondary' : 'text-text-primary')}>{a.reviewer.name}</p>
            <AssignmentStateBadge state={a.state} size="compact" />
            {ATTENTION_ORDER.filter(r => a.attention.includes(r)).map(r => <AttentionBadge key={r} reason={r} />)}
          </div>
          <p className="mt-0.5 truncate text-body-sm text-text-secondary">
            {a.reviewer.email}
            <span className="text-text-muted"> · </span>
            {a.creditInstitution?.name ?? 'College unknown'}
            {otherCollege && <span className="ml-2 rounded-sm bg-surface-container-high px-1.5 py-px text-label-sm font-label text-text-secondary">Another college</span>}
            {noAccount && <span className="ml-2 rounded-sm bg-surface-container-high px-1.5 py-px text-label-sm font-label text-text-secondary">No account yet</span>}
          </p>
        </div>

        {actions.length > 0 && (
          <div className="flex shrink-0 items-center gap-2">
            {primary && button(primary, primary === 'review' && a.state === 'submitted' ? 'primary' : 'secondary')}
            {secondary && button(secondary, 'secondary')}
            {more.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  showChevron={false}
                  className="rounded-md border border-border bg-surface-card px-2 py-1.5 normal-case tracking-normal hover:border-border-strong"
                >
                  <span className="sr-only">More actions for {a.reviewer.name}</span>
                  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="h-4 w-4"><circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" /></svg>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {more.map(action => (
                    <DropdownMenuItem
                      key={action}
                      destructive={action === 'remove'}
                      disabled={busyAction !== null}
                      onClick={() => onAction?.(action, a)}
                    >
                      {ACTION_LABELS[action]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>

      {/* Notes from the reviewer or coordinator */}
      {a.state === 'returned' && a.returnNote && (
        <p className="mt-3 rounded-sm border-l-2 border-error bg-error-container/60 px-3 py-2 text-body-sm text-on-error-container">
          <span className="font-semibold">Returned{a.returnCount > 1 ? ` ${a.returnCount} times` : ''}:</span> {a.returnNote}
        </p>
      )}
      {a.state === 'declined' && a.declineNote && (
        <p className="mt-3 rounded-sm border-l-2 border-border-strong bg-surface-container px-3 py-2 text-body-sm text-text-secondary">
          <span className="font-semibold">Declined:</span> {a.declineNote}
        </p>
      )}

      {/* Details */}
      <div className={cx('mt-3 grid gap-4 border-t border-border pt-3', showProgress ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]' : '')}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Meta label="Due">
            {a.dueAt ? (
              <span className={cx(a.attention.includes('overdue') && 'font-semibold text-error')}>
                {formatDay(a.dueAt)}
                {due !== null && !ended && a.state !== 'submitted' && a.state !== 'released' && (
                  <span className="ml-1 text-text-muted font-normal">
                    ({due < 0 ? `${-due}d late` : due === 0 ? 'today' : `in ${due}d`})
                  </span>
                )}
              </span>
            ) : <span className="text-text-muted">No due date</span>}
          </Meta>
          <Meta label="Pages">
            <span title={a.pages?.map(pageLabel).join(', ')}>{pagesSummary(a.pages, bookPageCount)}</span>
          </Meta>
          <Meta label={ended ? 'Ended' : 'Assigned'}>
            {formatDate(ended ? a.timeline.endedAt : a.timeline.assignedAt)}
          </Meta>
          {a.state === 'released' && <Meta label="Released">{formatDate(a.timeline.releasedAt)}</Meta>}
          {a.state === 'submitted' && <Meta label="Submitted">{formatDate(a.timeline.submittedAt)}</Meta>}
          {payment && <div className="col-span-2"><Meta label="Payment">{payment}</Meta></div>}
          <div className="col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-label-sm font-label">
            <TrainingItem label="Hub" on={a.training.hubCompletedOn} />
            <TrainingItem label="Rubric" on={a.training.rubricCompletedOn} />
          </div>
        </dl>
        {showProgress && <ReviewProgress progress={a.progress} now={now} />}
      </div>
    </article>
  )
}

export default AssignmentRow
