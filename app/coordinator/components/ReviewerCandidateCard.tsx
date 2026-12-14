'use client'

import type { ReviewerCandidate } from '@/lib/coordinator/types'
import { Checkbox } from '@/components/ui/Checkbox'
import { formatShortDay, initials } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface ReviewerCandidateCardProps {
  candidate: ReviewerCandidate
  /** The rubric being assigned, to pick the matching completed count. */
  rubricId: string
  selected: boolean
  onToggle: (candidate: ReviewerCandidate) => void
}

const TYPE_LABEL = { academic_peer: 'Academic peer', industry_expert: 'Industry expert' } as const

function Stat({ value, label, muted }: { value: string | number; label: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={cx('font-heading text-title-sm tabular-nums', muted ? 'text-text-muted' : 'text-text-primary')}>{value}</p>
      <p className="text-label-sm font-label text-text-muted">{label}</p>
    </div>
  )
}

/**
 * One search result in Assign. Structured instead of the prototype's three lines
 * of prose: who, fit (discipline, specializations, tags), load (completed, active,
 * next due) and training. Disabled with a reason when they already had this rubric.
 */
export function ReviewerCandidateCard({ candidate: c, rubricId, selected, onToggle }: ReviewerCandidateCardProps) {
  const disabled = c.alreadyOnRubric
  const completedHere = c.completedByRubric.find(x => x.rubric.id === rubricId)?.count ?? 0
  const completedAll = c.completedByRubric.reduce((n, x) => n + x.count, 0)
  const specializesHere = c.rubricSpecializations.some(r => r.id === rubricId)
  const id = `candidate-${c.person.id}`

  return (
    <label
      htmlFor={id}
      className={cx(
        'flex gap-3 rounded-md border p-3 transition-colors',
        disabled
          ? 'cursor-not-allowed border-border bg-surface-container-low opacity-70'
          : selected
            ? 'cursor-pointer border-primary bg-primary/5'
            : 'cursor-pointer border-border bg-surface-card hover:border-border-strong',
      )}
    >
      <Checkbox
        id={id}
        checked={selected}
        disabled={disabled}
        onChange={() => onToggle(c)}
        aria-label={`Select ${c.person.name}`}
        className="mt-1 self-start"
      />
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-label-md font-label font-semibold text-text-secondary">
        {initials(c.person.name)}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-body-md font-semibold text-text-primary">{c.person.name}</p>
          <span className={cx(
            'rounded-sm px-1.5 py-px text-label-sm font-label',
            c.isOwnInstitution ? 'bg-status-assigned-bg text-status-assigned-text' : 'bg-secondary-container/50 text-on-secondary-container',
          )}>
            {c.isOwnInstitution ? 'Your college' : c.person.institution?.name ?? 'College unknown'}
          </span>
          {c.reviewerType && <span className="text-label-sm font-label text-text-muted">{TYPE_LABEL[c.reviewerType]}</span>}
        </div>
        <p className="mt-0.5 truncate text-body-sm text-text-secondary">
          {c.person.email}
          {c.primaryDiscipline && <><span className="text-text-muted"> · </span>{c.primaryDiscipline}</>}
        </p>

        {(specializesHere || c.expertiseTags.length > 0) && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {specializesHere && (
              <li className="rounded-full bg-success-container px-2 py-0.5 text-label-sm font-label font-semibold text-success">Specializes in this rubric</li>
            )}
            {c.expertiseTags.slice(0, 4).map(t => (
              <li key={t} className="rounded-full border border-border px-2 py-0.5 text-label-sm font-label text-text-secondary">{t}</li>
            ))}
          </ul>
        )}

        {disabled && (
          <p className="mt-2 text-body-sm text-text-muted">Already has, or had, a review for this rubric.</p>
        )}
      </div>

      <div className="hidden shrink-0 grid-cols-3 gap-4 self-center text-right sm:grid">
        <Stat value={completedHere} label={`done here${completedAll > completedHere ? ` / ${completedAll}` : ''}`} muted={completedHere === 0} />
        <Stat value={c.activeCount} label="active" muted={c.activeCount === 0} />
        <Stat value={c.nextDueAt ? formatShortDay(c.nextDueAt) : '—'} label="next due" muted={!c.nextDueAt} />
      </div>
    </label>
  )
}

export default ReviewerCandidateCard
