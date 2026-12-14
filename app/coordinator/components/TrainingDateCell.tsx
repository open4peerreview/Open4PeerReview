'use client'

import { useState } from 'react'
import type { IsoDay } from '@/lib/coordinator/types'
import { formatDay } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface TrainingDateCellProps {
  /** What the training is, for screen readers: "Hub training for Ana Ruiz". */
  label: string
  value: IsoDay | null
  /** null clears a wrong entry. The caller calls recordTraining. */
  onSave?: (value: IsoDay | null) => void
  saving?: boolean
  error?: string
  /** Today, as the latest allowed date. */
  max?: IsoDay
}

/**
 * A training date in the Members table. Shows the date or "Not recorded", and turns
 * into a date input on click. The prototype said "click a date" with nothing that
 * looked clickable; this makes the edit affordance visible on hover and focus.
 */
export function TrainingDateCell({ label, value, onSave, saving = false, error, max }: TrainingDateCellProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')

  if (!onSave) {
    return value
      ? <span className="text-body-sm text-text-primary">{formatDay(value)}</span>
      : <span className="text-body-sm text-text-muted">Not recorded</span>
  }

  if (editing) {
    return (
      <form
        className="flex flex-col gap-1.5"
        onSubmit={e => { e.preventDefault(); onSave(draft || null); setEditing(false) }}
      >
        <input
          type="date"
          aria-label={label}
          value={draft}
          max={max}
          autoFocus
          onChange={e => setDraft(e.target.value)}
          className="w-36 rounded-sm border border-border bg-surface-card px-2 py-1 text-body-sm text-text-primary focus:border-primary focus:outline-none"
        />
        <div className="flex items-center gap-2 text-label-sm font-label">
          <button type="submit" className="font-semibold text-primary hover:underline">Save</button>
          {value && <button type="button" onClick={() => { onSave(null); setEditing(false) }} className="text-error hover:underline">Clear</button>}
          <button type="button" onClick={() => { setDraft(value ?? ''); setEditing(false) }} className="text-text-muted hover:underline">Cancel</button>
        </div>
      </form>
    )
  }

  return (
    <div>
      <button
        type="button"
        aria-label={`${label}: ${value ? formatDay(value) : 'not recorded'}. Edit`}
        disabled={saving}
        onClick={() => { setDraft(value ?? ''); setEditing(true) }}
        className={cx(
          'group inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 -mx-1.5 text-body-sm transition-colors',
          'hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          value ? 'text-text-primary' : 'text-text-muted',
          saving && 'opacity-60',
        )}
      >
        {value ? (
          <>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
            {formatDay(value)}
          </>
        ) : 'Not recorded'}
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <path d="M10.5 2.5l3 3L6 13H3v-3l7.5-7.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      </button>
      {error && <p role="alert" className="mt-1 text-label-sm font-label text-error">{error}</p>}
    </div>
  )
}

export default TrainingDateCell
