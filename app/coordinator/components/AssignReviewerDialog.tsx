'use client'

import { useState } from 'react'
import type {
  ApiError, AssignInput, Assignment, Book, BookRubric, Institution, IsoDay, Rubric, ReviewerCandidate, ReviewerQuery,
} from '@/lib/coordinator/types'
import { Modal, ModalContent } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Banner } from '@/components/ui/Banner'
import { EmptyState } from '@/components/ui/EmptyState'
import { ReviewerCandidateCard } from './ReviewerCandidateCard'
import { PageScopePicker } from './PageScopePicker'
import { CompensationFields, type CompensationValue } from './CompensationFields'
import { formatDay, pagesSummary } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export type CandidateFilters = Omit<ReviewerQuery, 'documentId' | 'rubricId'>

export interface AskAvailabilityInput {
  people: ReviewerCandidate[]
  pages: string[] | null
  dueAt: IsoDay | null
}

export interface AssignReviewerDialogProps {
  open: boolean
  onClose: () => void
  book: Book
  rubric: BookRubric
  managingInstitution: Institution
  candidates: ReviewerCandidate[]
  candidatesLoading?: boolean
  filters: CandidateFilters
  onFiltersChange: (filters: CandidateFilters) => void
  /** Choices for the filter selects. */
  disciplines: string[]
  rubrics: Rubric[]
  institutions: Institution[]
  onAssign: (input: AssignInput) => void
  /** Opens an email draft to the selected people; the caller calls logContact. */
  onAskAvailability: (input: AskAvailabilityInput) => void
  submitting?: 'assign' | 'ask' | null
  /** The last error from assignReviewer. VALIDATION errors show beside their field. */
  error?: ApiError | null
  /**
   * Part 4 (ST-10): hand this reviewer's work to someone else. The pages and
   * due date stay, so their fields are read only, one person can be chosen,
   * and there is no availability ask. `onAssign` then carries that reviewer's
   * pages and date; the caller calls `reassign`, not `assignReviewer`.
   */
  reassigning?: Assignment | null
}

const EMPTY_COMP: CompensationValue = { paidBy: null, homeApprovalConfirmed: false }

/**
 * Assign: find a reviewer, choose pages and a due date, settle payment, and either
 * assign one person or ask several about availability. Two columns so the
 * details stay visible while scrolling candidates, and the buttons never scroll away.
 */
export function AssignReviewerDialog({
  open, onClose, book, rubric, managingInstitution, candidates, candidatesLoading = false,
  filters, onFiltersChange, disciplines, rubrics, institutions, onAssign, onAskAvailability,
  submitting = null, error = null, reassigning = null,
}: AssignReviewerDialogProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [pages, setPages] = useState<string[] | null>(
    reassigning ? (reassigning.pages?.map(p => p.url) ?? null) : (rubric.lastAsk?.pages ?? null),
  )
  const [dueAt, setDueAt] = useState<IsoDay | null>(reassigning ? reassigning.dueAt : (rubric.lastAsk?.dueAt ?? null))
  const [comp, setComp] = useState<CompensationValue>(EMPTY_COMP)
  const [invite, setInvite] = useState<{ name: string; email: string; institutionId: string } | null>(null)

  const selected = candidates.filter(c => selectedIds.includes(c.person.id))
  const single = selected.length === 1 ? selected[0] : null
  const inviteCollegeIsOther = invite !== null && invite.institutionId !== managingInstitution.id
  const needsComp = (single !== null && !single.isOwnInstitution) || inviteCollegeIsOther
  const compReady = !needsComp || (comp.paidBy !== null && (comp.paidBy !== 'home_institution' || comp.homeApprovalConfirmed))
  const inviteReady = invite !== null && invite.name.trim() !== '' && invite.email.trim() !== ''
  const canAssign = (invite ? inviteReady : single !== null) && compReady && (pages === null || pages.length > 0)

  // An error describes the inputs it was sent with. Remember them when the error
  // arrives, and stop showing it once the coordinator changes any of them, so a
  // corrected field does not keep its old message until the next submit.
  const inputsKey = JSON.stringify([selectedIds, pages, dueAt, comp, invite])
  const [errorFor, setErrorFor] = useState({ error, inputsKey })
  if (errorFor.error !== error) setErrorFor({ error, inputsKey })
  const shownError = error && errorFor.inputsKey === inputsKey ? error : null

  const fieldError = (...fields: string[]) => (shownError?.code === 'VALIDATION' && shownError.field && fields.includes(shownError.field) ? shownError.message : undefined)
  const generalError = shownError && !(shownError.code === 'VALIDATION' && shownError.field) ? shownError : null

  const toggle = (c: ReviewerCandidate) => {
    setInvite(null)
    setSelectedIds(ids => ids.includes(c.person.id)
      ? ids.filter(id => id !== c.person.id)
      : reassigning ? [c.person.id] : [...ids, c.person.id])
    setComp(EMPTY_COMP)
  }

  const submit = () => {
    if (!canAssign) return
    onAssign({
      documentId: book.id,
      rubricId: rubric.rubricId,
      pages,
      dueAt,
      reviewer: invite
        ? { name: invite.name.trim(), email: invite.email.trim(), institutionId: invite.institutionId || null }
        : { userId: single!.person.id },
      ...(needsComp && comp.paidBy ? { compensation: { paidBy: comp.paidBy, homeApprovalConfirmed: comp.homeApprovalConfirmed } } : {}),
    })
  }

  const busy = submitting !== null
  const otherCollegeName = invite
    ? institutions.find(i => i.id === invite.institutionId)?.name ?? null
    : single?.person.institution?.name ?? null

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose}>
      <ModalContent className="flex h-[88vh] max-w-5xl flex-col">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">{reassigning ? 'Reassign' : 'Assign reviewer'}</p>
            <h2 className="mt-1 font-heading text-heading-sm text-text-primary leading-snug">
              {reassigning ? `${reassigning.reviewer.name}’s work on ${rubric.rubricTitle}` : rubric.rubricTitle}
            </h2>
            <p className="mt-0.5 truncate text-body-sm text-text-secondary">{book.title}</p>
          </div>
          <Button variant="icon" onClick={onClose} disabled={busy} aria-label="Close">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </Button>
        </header>

        <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_320px]">
          {/* Candidates */}
          <section aria-label="Find a reviewer" className="flex min-h-0 flex-col border-border md:border-r">
            <div className="grid gap-4 border-b border-border px-6 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2 lg:col-span-4">
                <Input
                  placeholder="Search name, email or expertise"
                  aria-label="Search reviewers"
                  value={filters.text ?? ''}
                  onChange={e => onFiltersChange({ ...filters, text: e.target.value || undefined })}
                />
              </div>
              <Select size="compact" aria-label="Discipline" value={filters.discipline ?? ''} onChange={e => onFiltersChange({ ...filters, discipline: e.target.value || undefined })}>
                <option value="">Any discipline</option>
                {disciplines.map(d => <option key={d} value={d}>{d}</option>)}
              </Select>
              <Select size="compact" aria-label="Specialization" value={filters.specializationId ?? ''} onChange={e => onFiltersChange({ ...filters, specializationId: e.target.value || undefined })}>
                <option value="">Any specialization</option>
                {rubrics.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}
              </Select>
              <Select size="compact" aria-label="College" value={filters.institutionId ?? ''} onChange={e => onFiltersChange({ ...filters, institutionId: e.target.value || undefined })}>
                <option value="">Any college</option>
                {institutions.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
              </Select>
              <p className="self-end text-right text-body-sm text-text-muted">{candidatesLoading ? 'Searching…' : `${candidates.length} found`}</p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4" aria-busy={candidatesLoading}>
              {candidatesLoading && candidates.length === 0 ? (
                <ul className="flex flex-col gap-2">
                  {[0, 1, 2].map(i => <li key={i} className="h-20 animate-pulse rounded-md bg-surface-container" />)}
                </ul>
              ) : candidates.length === 0 ? (
                <EmptyState message="No reviewers match" sub="Clear a filter, or invite someone without an account." className="py-10" />
              ) : (
                <ul className={cx('flex flex-col gap-2', candidatesLoading && 'opacity-60')}>
                  {candidates.map(c => (
                    <li key={c.person.id}>
                      <ReviewerCandidateCard candidate={c} rubricId={rubric.rubricId} selected={selectedIds.includes(c.person.id)} onToggle={toggle} />
                    </li>
                  ))}
                </ul>
              )}

              {/* Someone without an account */}
              <div className="mt-4 rounded-md border border-dashed border-border p-4">
                {invite === null ? (
                  <button
                    type="button"
                    onClick={() => { setSelectedIds([]); setComp(EMPTY_COMP); setInvite({ name: '', email: '', institutionId: managingInstitution.id }) }}
                    className="text-body-sm font-semibold text-text-primary underline-offset-2 hover:underline"
                  >
                    + Assign someone without an account
                  </button>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Input label="Name" required value={invite.name} error={fieldError('name')} onChange={e => setInvite({ ...invite, name: e.target.value })} />
                    <Input label="Email" type="email" required value={invite.email} error={fieldError('email')} onChange={e => setInvite({ ...invite, email: e.target.value })} />
                    <Select label="College" value={invite.institutionId} onChange={e => { setInvite({ ...invite, institutionId: e.target.value }); setComp(EMPTY_COMP) }}>
                      {institutions.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                      <option value="">Unknown</option>
                    </Select>
                    <p className="text-body-sm text-text-muted sm:col-span-2">They get an invitation by email and answer after signing up.</p>
                    <button type="button" onClick={() => setInvite(null)} className="justify-self-end text-body-sm text-text-secondary hover:underline">Cancel</button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Details */}
          <aside aria-label="Assignment details" className="flex min-h-0 flex-col gap-6 overflow-y-auto bg-surface-container-low px-6 py-5">
            <div>
              <p className="text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">Selected</p>
              {invite ? (
                <p className="mt-2 text-body-sm text-text-primary">{invite.name || 'New person'} <span className="text-text-muted">(invite)</span></p>
              ) : selected.length === 0 ? (
                <p className="mt-2 text-body-sm text-text-muted">
                  {reassigning ? 'Pick the person who takes over.' : 'Pick one person to assign, or several to ask about availability.'}
                </p>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {selected.map(c => (
                    <li key={c.person.id} className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-body-sm text-on-primary">
                      {c.person.name}
                      <button type="button" aria-label={`Remove ${c.person.name}`} onClick={() => toggle(c)} className="text-on-primary/70 hover:text-on-primary">×</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {reassigning ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div>
                  <dt className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Pages</dt>
                  <dd className="mt-0.5 text-body-sm text-text-primary">{pagesSummary(reassigning.pages, book.pages.length)}</dd>
                </div>
                <div>
                  <dt className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Due</dt>
                  <dd className="mt-0.5 text-body-sm text-text-primary">{reassigning.dueAt ? formatDay(reassigning.dueAt) : 'No due date'}</dd>
                </div>
                <p className="col-span-2 text-body-sm text-text-muted">
                  The same pages and date pass to the new reviewer. {reassigning.reviewer.name}’s draft is kept and locked; only its numbers stay visible.
                </p>
              </dl>
            ) : (
              <>
                <PageScopePicker
                  pages={book.pages}
                  value={pages}
                  onChange={setPages}
                  uncovered={rubric.uncoveredPages.map(p => p.url)}
                  error={fieldError('pages')}
                  disabled={busy}
                />

                <Input
                  label="Due date"
                  optional
                  type="date"
                  value={dueAt ?? ''}
                  onChange={e => setDueAt(e.target.value || null)}
                  error={fieldError('dueAt')}
                  disabled={busy}
                />
              </>
            )}

            {needsComp && (
              <CompensationFields
                reviewerCollege={otherCollegeName}
                value={comp}
                onChange={setComp}
                error={fieldError('compensation', 'paidBy', 'homeApprovalConfirmed')}
                disabled={busy}
              />
            )}
          </aside>
        </div>

        {/* Footer */}
        <footer className="flex flex-col gap-3 border-t border-border bg-surface-card px-6 py-4">
          {generalError && <Banner tone="error">{generalError.message}</Banner>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p className="mr-auto text-body-sm text-text-muted">
              {reassigning
                ? 'The new reviewer is asked to accept and starts blank.'
                : selected.length > 1 ? `Assign takes one person. Ask all ${selected.length} about availability first.` : 'Assigning sends the reviewer a request to accept.'}
            </p>
            {!reassigning && (
              <Button
                variant="secondary"
                disabled={selected.length === 0 || busy}
                loading={submitting === 'ask'}
                onClick={() => onAskAvailability({ people: selected, pages, dueAt })}
              >
                Ask availability{selected.length > 1 ? ` (${selected.length})` : ''}
              </Button>
            )}
            <Button variant="primary" disabled={!canAssign || busy} loading={submitting === 'assign'} onClick={submit}>
              {reassigning ? 'Reassign' : 'Assign'}
            </Button>
          </div>
        </footer>
      </ModalContent>
    </Modal>
  )
}

export default AssignReviewerDialog
