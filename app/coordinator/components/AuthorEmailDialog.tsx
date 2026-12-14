'use client'

import { useState } from 'react'
import type { ApiError, Book, Result } from '@/lib/coordinator/types'
import { Modal, ModalContent } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Banner } from '@/components/ui/Banner'

export interface AuthorEmailDialogProps {
  open: boolean
  onClose: () => void
  book: Book
  /** registerSubmission with the new email. The dialog closes when it succeeds. */
  onSave: (authorEmail: string) => Promise<Result<Book>>
}

/**
 * ST-1: correct the author's email while they have not joined. The contract
 * checks the address and refuses once the author has an account; a VALIDATION
 * error shows beside the field, anything else in a banner.
 */
export function AuthorEmailDialog({ open, onClose, book, onSave }: AuthorEmailDialogProps) {
  const [email, setEmail] = useState(book.author.email)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  const next = email.trim()
  const canSave = !saving && next.length > 0 && next.toLowerCase() !== book.author.email.toLowerCase()
  const fieldError = error?.code === 'VALIDATION' && error.field === 'authorEmail' ? error.message : undefined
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
        <form className="flex flex-col" onSubmit={e => { e.preventDefault(); void save() }} noValidate>
          <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
            <div className="min-w-0">
              <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Author email</p>
              <h2 className="mt-1 font-heading text-heading-sm text-text-primary leading-snug">{book.title}</h2>
              <p className="mt-0.5 truncate text-body-sm text-text-secondary">
                {book.author.name ? `${book.author.name} · ` : ''}currently {book.author.email}
              </p>
            </div>
            <Button type="button" variant="icon" onClick={onClose} disabled={saving} aria-label="Close">
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </Button>
          </header>

          <div className="flex flex-col gap-4 px-6 py-5">
            <p className="text-body-sm text-text-secondary">
              The author has not joined yet, so the email can still change. The report goes to the new address, and an invite is sent if nobody has an account with it.
            </p>
            <Input
              label="Author email"
              type="email"
              value={email}
              // A new address answers the old error, so stop showing it until the next save.
              onChange={e => { setEmail(e.target.value); setError(null) }}
              error={fieldError}
              disabled={saving}
              autoFocus
            />
            {generalError && (
              <Banner tone="error">{generalError.message}{generalError.code === 'CONFLICT' && ' Reload to see the current state.'}</Banner>
            )}
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!canSave} loading={saving}>Save email</Button>
          </footer>
        </form>
      </ModalContent>
    </Modal>
  )
}

export default AuthorEmailDialog
