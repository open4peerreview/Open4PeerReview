'use client'

import type { ApiError, Book } from '@/lib/coordinator/types'
import { Modal, ModalContent } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Banner } from '@/components/ui/Banner'

export interface CloseCycleDialogProps {
  open: boolean
  onClose: () => void
  book: Book
  /**
   * From the contract's CONFLICT: what closing now would cancel. null before the
   * first attempt, when only the plain "close this cycle?" question is shown.
   */
  openWork: { assignments: number; submittedReviews: number } | null
  submitting?: boolean
  error?: ApiError | null
  /** closeCycle; once openWork is known, again with cancelOpenWork: true. */
  onConfirm: () => void
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * ST-12: the confirmation before closing a cycle, which cannot be undone. Every
 * close is confirmed here first. If the contract then reports open work or a
 * rubric with nobody on it, the same dialog says exactly what would be
 * cancelled; those counts come from the backend, not from the card.
 */
export function CloseCycleDialog({ open, onClose, book, openWork, submitting = false, error = null, onConfirm }: CloseCycleDialogProps) {
  const noReviewer = book.rubrics.filter(r => r.assignments.length === 0)
  const parts: string[] = []
  if (openWork && openWork.assignments > 0) {
    parts.push(
      `${plural(openWork.assignments, 'assignment')} still open`
      + (openWork.submittedReviews > 0 ? `, including ${plural(openWork.submittedReviews, 'submitted review')} not yet released` : ''),
    )
  }
  if (openWork && noReviewer.length > 0) {
    parts.push(`${plural(noReviewer.length, 'rubric')} with no reviewer (${noReviewer.map(r => r.rubricTitle).join(', ')})`)
  }

  return (
    <Modal open={open} onClose={submitting ? () => {} : onClose}>
      <ModalContent className="h-auto max-w-md">
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Close cycle</p>
            <h2 className="mt-1 font-heading text-heading-sm text-text-primary leading-snug">
              {openWork ? 'Some work is not finished' : 'Close this cycle?'}
            </h2>
            <p className="mt-0.5 truncate text-body-sm text-text-secondary">{book.title}</p>
          </div>
          <Button variant="icon" onClick={onClose} disabled={submitting} aria-label="Close">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </Button>
        </header>

        <div className="flex flex-col gap-4 px-6 py-5 text-body-md text-text-secondary">
          {openWork && (
            // The rubric list comes from the card and can be stale; never print an empty sentence.
            <p>{parts.length > 0 ? `This book has ${parts.join(' and ')}.` : 'This book still has unfinished work.'}</p>
          )}
          <ul className="list-disc space-y-1 pl-5 text-body-sm">
            {openWork && openWork.assignments > 0 && (
              <li>Closing cancels the open work. Those reviewers can no longer edit, and a submitted review that was not released stays unseen by the author.</li>
            )}
            <li>Released reviews stay released and visible to the author.</li>
            <li>The book moves to Closed and keeps its full history. This cannot be undone.</li>
          </ul>
          {error && <Banner tone="error">{error.message}</Banner>}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>Keep open</Button>
          <Button variant="destructive" size="sm" onClick={onConfirm} loading={submitting} disabled={submitting}>
            {openWork && openWork.assignments > 0 ? `Cancel ${plural(openWork.assignments, 'assignment')} and close` : 'Close cycle'}
          </Button>
        </footer>
      </ModalContent>
    </Modal>
  )
}

export default CloseCycleDialog
