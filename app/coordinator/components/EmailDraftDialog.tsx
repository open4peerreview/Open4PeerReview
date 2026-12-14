'use client'

import { useState } from 'react'
import type { ApiError } from '@/lib/coordinator/types'
import { Modal, ModalContent } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Banner } from '@/components/ui/Banner'
import { mailtoHref, type EmailDraft } from './emailDrafts'

export interface EmailDraftDialogProps {
  open: boolean
  onClose: () => void
  draft: EmailDraft
  /** Whether logContact is still running, and what it came back with. */
  logging?: boolean
  logError?: ApiError | null
}

/**
 * Shows an email draft the coordinator sends from their own email app: the
 * recipients, the text, Copy for both, and "Open in email app" (mailto: with
 * the recipients in BCC). The platform sends nothing. Used for asking
 * availability (Part 3), check-ins and reminders (Part 4) and reminding an
 * author (Part 6).
 */
export function EmailDraftDialog({ open, onClose, draft, logging = false, logError = null }: EmailDraftDialogProps) {
  const [copied, setCopied] = useState<'addresses' | 'text' | null>(null)
  const addresses = draft.to.map(t => t.email).join(', ')
  const text = `Subject: ${draft.subject}\n\n${draft.body}`

  const copy = async (what: 'addresses' | 'text', value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(what)
      setTimeout(() => setCopied(c => (c === what ? null : c)), 2000)
    } catch {
      setCopied(null)
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <ModalContent className="flex h-[min(88vh,46rem)] max-w-2xl flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Email draft</p>
            <h2 className="mt-1 font-heading text-heading-sm text-text-primary leading-snug">{draft.title}</h2>
            <p className="mt-1 text-body-sm text-text-secondary">You send this from your own email app. The platform sends nothing.</p>
          </div>
          <Button variant="icon" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </Button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
          {logError && (
            <Banner tone="warning" title="Not recorded in the history">{logError.message} You can still send the email.</Banner>
          )}

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">
                To (BCC) · {draft.to.length}
              </h3>
              <Button size="sm" variant="text" onClick={() => copy('addresses', addresses)}>
                {copied === 'addresses' ? 'Copied' : 'Copy addresses'}
              </Button>
            </div>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {draft.to.map(t => (
                <li key={t.email} className="rounded-full bg-surface-container px-2.5 py-0.5 text-body-sm text-text-primary" title={t.email}>
                  {t.name} <span className="text-text-muted">{t.email}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex min-h-0 flex-col">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">Text</h3>
              <Button size="sm" variant="text" onClick={() => copy('text', text)}>
                {copied === 'text' ? 'Copied' : 'Copy text'}
              </Button>
            </div>
            <p className="mt-2 text-body-sm font-semibold text-text-primary">{draft.subject}</p>
            <pre className="mt-2 whitespace-pre-wrap rounded-md border border-border bg-surface-container-low p-4 font-body text-body-sm text-text-primary">{draft.body}</pre>
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
          <p className="text-body-sm text-text-muted" aria-live="polite">
            {logging ? 'Recording in the history…' : logError ? '' : 'Recorded in the book’s history.'}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>Done</Button>
            <Button size="sm" asChild>
              <a href={mailtoHref(draft)}>Open in email app</a>
            </Button>
          </div>
        </footer>
      </ModalContent>
    </Modal>
  )
}

export default EmailDraftDialog
