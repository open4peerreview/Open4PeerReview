'use client'

import type { Payer } from '@/lib/coordinator/types'
import { Checkbox } from '@/components/ui/Checkbox'
import { Radio } from '@/components/ui/Radio'
import { PAYER_LABELS } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface CompensationValue {
  paidBy: Payer | null
  homeApprovalConfirmed: boolean
}

export interface CompensationFieldsProps {
  /** The reviewer's college, for the wording. null when unknown. */
  reviewerCollege: string | null
  value: CompensationValue
  onChange: (value: CompensationValue) => void
  /** From a VALIDATION error with field "compensation" or "paidBy". */
  error?: string
  disabled?: boolean
}

const HINTS: Record<Payer, string> = {
  home_institution: 'Their college pays. Confirm the approval with them first.',
  managing_institution: 'Your college pays for this review.',
  unpaid: 'The reviewer volunteers.',
}

/**
 * Who pays a reviewer from another college, and the home-college approval.
 * Only shown when the selected reviewer is not from the managing college
 * (assignment checks 6 and 7).
 */
export function CompensationFields({ reviewerCollege, value, onChange, error, disabled }: CompensationFieldsProps) {
  const payers: Payer[] = ['home_institution', 'managing_institution', 'unpaid']
  return (
    <fieldset disabled={disabled} className="rounded-md border border-border bg-surface-container-low p-4">
      <legend className="px-1 text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">
        Who pays? <span className="ml-1 text-error" aria-hidden="true">*</span>
      </legend>
      <p className="text-body-sm text-text-muted">
        {reviewerCollege ? `This reviewer is from ${reviewerCollege}.` : 'This reviewer’s college is unknown.'} Payment and approval happen outside the platform.
      </p>

      <div className="mt-3 flex flex-col gap-2">
        {payers.map(p => {
          const id = `payer-${p}`
          const active = value.paidBy === p
          return (
            <label
              key={p}
              htmlFor={id}
              className={cx(
                'flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 transition-colors',
                active ? 'border-primary bg-surface-card' : 'border-border bg-surface-card hover:border-border-strong',
              )}
            >
              <span className="mt-0.5"><Radio id={id} name="paidBy" checked={active} onChange={() => onChange({ paidBy: p, homeApprovalConfirmed: p === 'home_institution' ? value.homeApprovalConfirmed : false })} /></span>
              <span>
                <span className="block text-body-sm font-semibold text-text-primary">{PAYER_LABELS[p]}</span>
                <span className="block text-body-sm text-text-muted">{HINTS[p]}</span>
              </span>
            </label>
          )
        })}
      </div>

      {value.paidBy === 'home_institution' && (
        <label htmlFor="home-approval" className="mt-3 flex cursor-pointer items-start gap-3 rounded-md border border-secondary/50 bg-secondary-container/30 px-3 py-2">
          <span className="mt-0.5">
            <Checkbox
              id="home-approval"
              checked={value.homeApprovalConfirmed}
              onChange={e => onChange({ ...value, homeApprovalConfirmed: e.target.checked })}
            />
          </span>
          <span className="text-body-sm text-text-primary">
            I confirmed with {reviewerCollege ?? 'their college'} that they approve this review.
            <span className="block text-text-muted">Your name and the time are saved with the assignment.</span>
          </span>
        </label>
      )}

      {error && <p role="alert" className="mt-2 text-body-sm text-error">{error}</p>}
    </fieldset>
  )
}

export default CompensationFields
