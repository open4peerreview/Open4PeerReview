'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { ApiError, HomeReviewerWork, Institution, InstitutionReviewer, IsoDay, Result, Rubric, TrainingInput } from '@/lib/coordinator/types'
import { DataTable } from '@/components/ui/DataTable'
import { Banner } from '@/components/ui/Banner'
import { EmptyState } from '@/components/ui/EmptyState'
import { TrainingDateCell } from './TrainingDateCell'
import { compensationSummary, formatDate, formatShortDay } from './coordinatorFormat'
import { recordTraining } from '../contract-actions'

export interface MembersTablesProps {
  institution: Institution
  /** Dashboard.reviewers: every reviewer of this college with their training on record. */
  reviewers: InstitutionReviewer[]
  /** Every rubric, one training column each. */
  rubrics: Rubric[]
  /** listHomeReviewerWork: what this college's reviewers do for other colleges. */
  homeWork: Result<HomeReviewerWork[]>
  /** Today, as the latest date a training can have. The backend checks it too. */
  today: IsoDay
  /** Anything the contract does not carry, rendered below (the Submitted domains table). */
  domains?: ReactNode
}

/** One cell's key: a reviewer and a training. */
function cellKey(reviewerId: string, training: TrainingInput['training']) {
  return `${reviewerId}:${training.kind === 'hub' ? 'hub' : training.rubricId}`
}

function TrainingPair({ hub, rubric }: { hub: IsoDay | null; rubric: IsoDay | null }) {
  const item = (label: string, on: IsoDay | null) => (
    <span className={on ? 'text-text-secondary' : 'text-text-muted'}>
      {label} {on ? formatShortDay(on) : 'not recorded'}
    </span>
  )
  return <span className="flex flex-col gap-0.5 text-label-sm font-label">{item('Hub', hub)}{item('Rubric', rubric)}</span>
}

/**
 * The Members page on the contract (ST-18, ST-16). Training dates are edited in
 * place and saved through recordTraining; the contract's VALIDATION shows beside
 * the cell. The work-for-other-colleges table shows who, for which college,
 * which book and rubric, the dates, who pays and the training. Never ratings,
 * progress or review text: the contract does not carry them for this list.
 */
export function MembersTables({ institution, reviewers: initialReviewers, rubrics, homeWork, today, domains }: MembersTablesProps) {
  const router = useRouter()
  const [reviewers, setReviewers] = useState(initialReviewers)
  // A refresh or another college brings a new list, which replaces this one.
  const [received, setReceived] = useState(initialReviewers)
  if (received !== initialReviewers) {
    setReceived(initialReviewers)
    setReviewers(initialReviewers)
  }
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [cellErrors, setCellErrors] = useState<Record<string, string | undefined>>({})
  const [error, setError] = useState<ApiError | null>(null)

  const save = async (reviewer: InstitutionReviewer, training: TrainingInput['training'], completedOn: IsoDay | null) => {
    const key = cellKey(reviewer.person.id, training)
    setSaving(s => ({ ...s, [key]: true }))
    setCellErrors(e => ({ ...e, [key]: undefined }))
    setError(null)
    let result: Awaited<ReturnType<typeof recordTraining>>
    try {
      result = await recordTraining({ reviewerId: reviewer.person.id, training, completedOn })
    } catch {
      setCellErrors(e => ({ ...e, [key]: 'This may not have been saved. Reload to check.' }))
      return
    } finally {
      setSaving(s => ({ ...s, [key]: false }))
    }
    if (result.ok) {
      // The contract returns that reviewer with every training; the other lists refresh.
      setReviewers(list => list.map(r => (r.person.id === result.data.person.id ? result.data : r)))
      router.refresh()
    } else if (result.error.code === 'VALIDATION' && result.error.field === 'completedOn') {
      setCellErrors(e => ({ ...e, [key]: result.error.message }))
    } else {
      setError(result.error)
    }
  }

  const cell = (reviewer: InstitutionReviewer, training: TrainingInput['training'], label: string, value: IsoDay | null) => {
    const key = cellKey(reviewer.person.id, training)
    return (
      <TrainingDateCell
        label={`${label} for ${reviewer.person.name}`}
        value={value}
        max={today}
        saving={saving[key]}
        error={cellErrors[key]}
        onSave={v => { void save(reviewer, training, v) }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="members-training">
        <h2 id="members-training" className="font-heading text-title-lg text-text-primary">Reviewers and training</h2>
        <p className="mt-1 mb-4 text-body-sm text-text-secondary">
          Click a date to change it. Training is for information: a reviewer can be assigned without it.
        </p>
        {error && (
          <Banner tone="error" className="mb-4" title="The training could not be saved" onDismiss={() => setError(null)}>
            {error.message}{error.code === 'CONFLICT' && ' Reload to see the current state.'}
          </Banner>
        )}
        {reviewers.length === 0 ? (
          <EmptyState message={`No reviewers at ${institution.name} yet.`} sub="People who join with this college and the reviewer role appear here." />
        ) : (
          <DataTable
            caption={`Reviewers at ${institution.name}`}
            rows={reviewers}
            rowKey={r => r.person.id}
            columns={[
              {
                id: 'who',
                header: 'Reviewer',
                cell: r => <><p className="font-semibold">{r.person.name}</p><p className="text-text-muted">{r.person.email}</p></>,
              },
              { id: 'hub', header: 'Hub training', cell: r => cell(r, { kind: 'hub' }, 'Hub training', r.hubCompletedOn) },
              ...rubrics.map(rb => ({
                id: rb.id,
                header: rb.title,
                cell: (r: InstitutionReviewer) =>
                  cell(r, { kind: 'rubric', rubricId: rb.id }, `${rb.title} training`, r.rubrics.find(x => x.rubric.id === rb.id)?.completedOn ?? null),
              })),
            ]}
          />
        )}
      </section>

      <section aria-labelledby="members-home-work">
        <h2 id="members-home-work" className="font-heading text-title-lg text-text-primary">Work for other colleges</h2>
        <p className="mt-1 mb-4 text-body-sm text-text-secondary">
          Reviews your reviewers do for books another college manages. You see the assignment and who pays, never the ratings or the text.
        </p>
        {!homeWork.ok ? (
          <Banner tone="error" title="This list could not be loaded">{homeWork.error.message}</Banner>
        ) : homeWork.data.length === 0 ? (
          <EmptyState message="None of your reviewers is working for another college." />
        ) : (
          <DataTable
            caption="Work for other colleges"
            rows={homeWork.data}
            rowKey={w => w.assignmentId}
            columns={[
              { id: 'who', header: 'Reviewer', cell: w => <><p className="font-semibold">{w.reviewer.name}</p><p className="text-text-muted">{w.reviewer.email}</p></> },
              { id: 'for', header: 'College', cell: w => w.forInstitution.name },
              { id: 'book', header: 'Book', cell: w => w.resourceTitle },
              { id: 'rubric', header: 'Rubric', cell: w => w.rubric.title },
              { id: 'assigned', header: 'Assigned', cell: w => formatDate(w.assignedAt) },
              {
                id: 'completed',
                header: 'Completed',
                cell: w => w.completedAt ? formatDate(w.completedAt) : <span className="text-text-muted">Not completed</span>,
              },
              { id: 'pay', header: 'Payment', cell: w => compensationSummary(w.compensation) ?? <span className="text-text-muted">—</span> },
              { id: 'training', header: 'Training', cell: w => <TrainingPair hub={w.training.hubCompletedOn} rubric={w.training.rubricCompletedOn} /> },
            ]}
          />
        )}
      </section>

      {domains}
    </div>
  )
}

export default MembersTables
