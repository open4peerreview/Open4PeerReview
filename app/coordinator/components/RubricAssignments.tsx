'use client'

import { useState } from 'react'
import type { Assignment, BookRubric, Institution, Page } from '@/lib/coordinator/types'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { Banner } from '@/components/ui/Banner'
import { AssignmentRow, type AssignmentAction } from './AssignmentRow'
import { formatDateTime, formatShortDay, pageLabel } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface RubricAssignmentsProps {
  rubric: BookRubric
  managingInstitution: Institution
  bookPages: Page[]
  onAssign?: (rubric: BookRubric) => void
  onAction?: (action: AssignmentAction, assignment: Assignment) => void
  /** assignmentId → the action running on it. */
  busy?: Record<string, AssignmentAction | undefined>
  /** Accepting the book comes first; Assign stays hidden until then. */
  canAssign?: boolean
  readOnly?: boolean
  /** Which reviewer actions to offer on each row. Default: all. */
  available?: AssignmentAction[]
  now?: Date
}

/**
 * One rubric inside the book card: its status, every current reviewer, the pages
 * nobody covers, an Assign button and the earlier reviewers. Replaces the single
 * stepper row the card shows today, which cannot show several reviewers.
 */
export function RubricAssignments({
  rubric, managingInstitution, bookPages, onAssign, onAction, busy = {}, canAssign = true, readOnly = false, available, now,
}: RubricAssignmentsProps) {
  const [showPast, setShowPast] = useState(false)
  const count = rubric.assignments.length

  return (
    <section aria-label={rubric.rubricTitle} className="py-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-heading text-title-md text-text-primary">{rubric.rubricTitle}</h3>
        <StatusBadge variant={rubric.status} size="compact" />
        <span className="text-body-sm text-text-muted">
          {count === 0 ? 'No reviewer yet' : count === 1 ? '1 reviewer' : `${count} reviewers`}
        </span>
      </header>

      {rubric.uncoveredPages.length > 0 && (
        <Banner tone="warning" className="mt-3" title={`${rubric.uncoveredPages.length} page${rubric.uncoveredPages.length > 1 ? 's' : ''} not covered by any reviewer`}>
          {rubric.uncoveredPages.map(pageLabel).join(', ')}
        </Banner>
      )}

      {count > 0 && (
        <div className="mt-3 flex flex-col gap-3">
          {rubric.assignments.map(a => (
            <AssignmentRow
              key={a.assignmentId}
              assignment={a}
              managingInstitution={managingInstitution}
              bookPageCount={bookPages.length}
              onAction={onAction}
              busyAction={busy[a.assignmentId] ?? null}
              readOnly={readOnly}
              available={available}
              now={now}
            />
          ))}
        </div>
      )}

      {!readOnly && canAssign && (
        <button
          type="button"
          onClick={() => onAssign?.(rubric)}
          className={cx(
            'mt-3 flex w-full items-center gap-3 rounded-md border-2 border-dashed px-4 py-3 text-left transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            count === 0
              ? 'border-secondary/60 bg-secondary-container/20 hover:bg-secondary-container/40'
              : 'border-border hover:border-border-strong hover:bg-surface-container-low',
          )}
        >
          <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border-strong text-text-secondary">+</span>
          <span className="min-w-0 flex-1">
            <span className="block text-body-sm font-semibold text-text-primary">
              {count === 0 ? 'Assign a reviewer' : 'Add another reviewer'}
            </span>
            {rubric.lastAsk && (
              <span className="block text-body-sm text-text-muted">
                Availability asked {formatDateTime(rubric.lastAsk.askedAt)}
                {rubric.lastAsk.dueAt && ` · due ${formatShortDay(rubric.lastAsk.dueAt)}`}
                {' · '}{rubric.lastAsk.pages ? `${rubric.lastAsk.pages.length} pages` : 'whole book'}
              </span>
            )}
          </span>
        </button>
      )}

      {rubric.pastAssignments.length > 0 && (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast(v => !v)}
            className="inline-flex items-center gap-1 text-body-sm text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:underline"
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className={cx('h-3.5 w-3.5 transition-transform', showPast && 'rotate-90')}>
              <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {rubric.pastAssignments.length} earlier reviewer{rubric.pastAssignments.length > 1 ? 's' : ''}
          </button>
          {showPast && (
            <div className="mt-2 flex flex-col gap-2">
              {rubric.pastAssignments.map(a => (
                <AssignmentRow
                  key={a.assignmentId}
                  assignment={a}
                  managingInstitution={managingInstitution}
                  bookPageCount={bookPages.length}
                  readOnly
                  now={now}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export default RubricAssignments
