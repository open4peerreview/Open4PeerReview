'use client'

import { useState } from 'react'
import type { ApiError, Assignment, Book, IsoDay, Result } from '@/lib/coordinator/types'
import { Modal, ModalContent } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Checkbox } from '@/components/ui/Checkbox'
import { Banner } from '@/components/ui/Banner'
import { formatDay } from './coordinatorFormat'

export interface DueDateDialogProps {
  open: boolean
  onClose: () => void
  assignment: Assignment
  bookTitle: string
  /** setDueDate through the contract. The dialog closes when it succeeds. */
  onSave: (dueAt: IsoDay | null) => Promise<Result<Book>>
}

/**
 * ST-10: change one reviewer's due date, or take it away. The contract checks
 * the date (today or later); its VALIDATION error shows beside the field.
 */
export function DueDateDialog({ open, onClose, assignment: a, bookTitle, onSave }: DueDateDialogProps) {
  const [dueAt, setDueAt] = useState<IsoDay | null>(a.dueAt)
  const [none, setNone] = useState(a.dueAt === null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  const next = none ? null : dueAt
  const unchanged = next === a.dueAt
  const canSave = !saving && !unchanged && (none || !!dueAt)
  const fieldError = error?.code === 'VALIDATION' && error.field === 'dueAt' ? error.message : undefined
  const generalError = error && !fieldError ? error : null

  const save = async () => {
    if (!canSave) return
    setSaving(true)
    setError(null)
    const result = await onSave(next)
    setSaving(false)
    if (result.ok) onClose()
    else setError(result.error)
  }

  return (
    <Modal open={open} onClose={saving ? () => {} : onClose}>
      <ModalContent className="h-auto max-w-md">
        <form
          className="flex flex-col"
          onSubmit={e => { e.preventDefault(); void save() }}
        >
          <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
            <div className="min-w-0">
              <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Due date</p>
              <h2 className="mt-1 font-heading text-heading-sm text-text-primary leading-snug">{a.reviewer.name}</h2>
              <p className="mt-0.5 truncate text-body-sm text-text-secondary">{bookTitle}</p>
            </div>
            <Button type="button" variant="icon" onClick={onClose} disabled={saving} aria-label="Close">
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </Button>
          </header>

          <div className="flex flex-col gap-4 px-6 py-5">
            <p className="text-body-sm text-text-secondary">
              {a.dueAt ? <>Currently due {formatDay(a.dueAt)}.</> : 'No due date yet.'} The reviewer sees the new date on their dashboard.
            </p>
            <Input
              label="New due date"
              type="date"
              value={none ? '' : (dueAt ?? '')}
              // A new date answers the old error, so stop showing it until the next save.
              onChange={e => { setDueAt(e.target.value || null); setError(null) }}
              error={fieldError}
              disabled={saving || none}
              autoFocus
            />
            <label className="flex items-center gap-2 text-body-sm text-text-primary">
              <Checkbox checked={none} onChange={e => { setNone(e.target.checked); setError(null) }} disabled={saving} aria-label="No due date" />
              No due date
            </label>
            {generalError && <Banner tone="error">{generalError.message}</Banner>}
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!canSave} loading={saving}>Save date</Button>
          </footer>
        </form>
      </ModalContent>
    </Modal>
  )
}

export default DueDateDialog
