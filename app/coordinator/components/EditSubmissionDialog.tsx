'use client'

import { useMemo, useState } from 'react'
import type { ApiError, Book, License, Result, Rubric, SubmissionChanges } from '@/lib/coordinator/types'
import { LICENSES } from '@/lib/coordinator/types'
import { CC_LICENSE_LABELS, EXPERT_DOMAIN_LABELS, type ExpertDomain } from '@/types'
import { Modal, ModalContent } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { Checkbox } from '@/components/ui/Checkbox'
import { Banner } from '@/components/ui/Banner'

const OTHER = '__other__'

/**
 * The listed subject areas. The list's own "other" is left out: the single "Other"
 * option below (OTHER) stands for it and opens the free-text field, as in SubmissionModal.
 */
const SUBJECT_ENTRIES = (Object.entries(EXPERT_DOMAIN_LABELS) as [ExpertDomain, string][])
  .filter(([key]) => key !== 'other')
const SUBJECT_LABELS = Object.fromEntries(SUBJECT_ENTRIES) as Record<ExpertDomain, string>

/** The label the contract shows → the key it stores. */
function keyOfLabel<K extends string>(labels: Record<K, string>, label: string): K | null {
  const hit = (Object.entries(labels) as [K, string][]).find(([, l]) => l === label)
  return hit ? hit[0] : null
}

interface FormState {
  title: string
  authors: string
  subject: string
  customSubject: string
  license: License | ''
  disclosure: string
  disclosureTouched: boolean
  sourceUrl: string
  rubricIds: string[]
}

function initialState(book: Book): FormState {
  const subjectKey = keyOfLabel(SUBJECT_LABELS, book.discipline)
  return {
    title: book.title,
    authors: book.authors,
    subject: subjectKey ?? (book.discipline ? OTHER : ''),
    customSubject: subjectKey ? '' : book.discipline,
    license: keyOfLabel(CC_LICENSE_LABELS, book.ccLicense) ?? '',
    // The contract does not return the disclosure, so it is sent only when edited.
    disclosure: '',
    disclosureTouched: false,
    sourceUrl: book.fileType === 'pdf' ? '' : (book.pages[0]?.url ?? ''),
    rubricIds: book.rubrics.map(r => r.rubricId),
  }
}

export interface EditSubmissionDialogProps {
  open: boolean
  onClose: () => void
  book: Book
  /** Every rubric the college offers, for the checklist. */
  rubrics: Rubric[]
  /** Called with only the fields that changed. Resolves with the contract's result. */
  onSave: (changes: SubmissionChanges) => Promise<Result<Book>>
}

/**
 * Edit a submission's details on the contract (ST-2). Before acceptance the
 * link can change (not for PDFs) and the pages are read again; after
 * acceptance rubrics can be added but not removed, and the link is fixed.
 * Only changed fields are sent, so the history logs exactly what changed.
 */
export function EditSubmissionDialog({ open, onClose, book, rubrics, onSave }: EditSubmissionDialogProps) {
  const initial = useMemo(() => initialState(book), [book])
  const [form, setForm] = useState<FormState>(initial)
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)

  const accepted = book.acceptedAt !== null
  const linkLocked = book.fileType === 'pdf' || accepted
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm(f => ({ ...f, [key]: value }))

  const fieldError = (field: string) =>
    error?.code === 'VALIDATION' && error.field === field ? error.message : undefined
  const generalError = error && !(error.code === 'VALIDATION' && error.field) ? error : null

  const subjectValue = form.subject === OTHER ? form.customSubject.trim() : form.subject
  const initialSubjectValue = initial.subject === OTHER ? initial.customSubject.trim() : initial.subject

  const changes = useMemo<SubmissionChanges>(() => {
    const c: SubmissionChanges = {}
    if (form.title !== initial.title) c.title = form.title
    if (form.authors !== initial.authors) c.authors = form.authors
    if (subjectValue !== initialSubjectValue) c.subjectMatter = subjectValue
    if (form.license !== initial.license && form.license) c.license = form.license
    if (form.disclosureTouched) c.thirdPartyDisclosure = form.disclosure.trim() || null
    if (!linkLocked && form.sourceUrl.trim() !== initial.sourceUrl) c.sourceUrl = form.sourceUrl.trim()
    const same = form.rubricIds.length === initial.rubricIds.length && form.rubricIds.every(id => initial.rubricIds.includes(id))
    if (!same) c.rubricIds = form.rubricIds
    return c
  }, [form, initial, subjectValue, initialSubjectValue, linkLocked])
  const dirty = Object.keys(changes).length > 0

  const toggleRubric = (id: string) => {
    if (accepted && initial.rubricIds.includes(id)) return
    set('rubricIds', form.rubricIds.includes(id) ? form.rubricIds.filter(x => x !== id) : [...form.rubricIds, id])
  }

  const save = async () => {
    if (!dirty || busy) return
    setBusy(true)
    setError(null)
    const result = await onSave(changes)
    setBusy(false)
    if (result.ok) onClose()
    else setError(result.error)
  }

  const close = () => { if (!busy) onClose() }

  return (
    <Modal open={open} onClose={close}>
      <ModalContent className="flex h-[min(88vh,50rem)] max-w-2xl flex-col">
        <header className="border-b border-border px-6 py-4">
          <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Edit submission</p>
          <h2 className="mt-1 font-heading text-heading-sm text-text-primary leading-snug">{book.title}</h2>
          <p className="mt-1 text-body-sm text-text-secondary">
            {accepted
              ? 'Accepted: rubrics can be added but not removed, and the link cannot change.'
              : 'Not accepted yet: every detail can still change. A new link reads the pages again.'}
          </p>
        </header>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={e => { e.preventDefault(); void save() }}
          noValidate
        >
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            {generalError && (
              <Banner tone="error" title={generalError.code === 'CONFLICT' ? 'This no longer fits the current state' : 'Could not save'}>
                {generalError.message}{generalError.code === 'CONFLICT' && ' Reload the page to see the current state.'}
              </Banner>
            )}

            <Input label="Title" required value={form.title} error={fieldError('title')} onChange={e => set('title', e.target.value)} />
            <Input
              label="Author(s)"
              required
              value={form.authors}
              error={fieldError('authors')}
              helperText="Separate several authors with commas"
              onChange={e => set('authors', e.target.value)}
            />

            <div className="grid gap-5 sm:grid-cols-2">
              <Select label="Subject area" value={form.subject} error={fieldError('subjectMatter')} onChange={e => set('subject', e.target.value)}>
                <option value="">Choose a subject area</option>
                {SUBJECT_ENTRIES.map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
                <option value={OTHER}>Other</option>
              </Select>
              <Select label="License" value={form.license} error={fieldError('license')} onChange={e => set('license', e.target.value as License | '')}>
                <option value="">Choose a license</option>
                {LICENSES.map(l => <option key={l} value={l}>{CC_LICENSE_LABELS[l]}</option>)}
              </Select>
            </div>
            {form.subject === OTHER && (
              <Input label="Subject area (other)" value={form.customSubject} error={fieldError('subjectMatter')} onChange={e => set('customSubject', e.target.value)} />
            )}

            <Input
              label="Link"
              type="url"
              value={linkLocked && book.fileType === 'pdf' ? '' : form.sourceUrl}
              disabled={linkLocked}
              placeholder={book.fileType === 'pdf' ? 'A PDF has no link' : 'https://'}
              error={fieldError('sourceUrl')}
              helperText={
                book.fileType === 'pdf' ? 'A PDF cannot be replaced in this release.'
                  : accepted ? 'The link is fixed once a submission is accepted.'
                    : 'Changing the link reads the book’s pages again.'
              }
              onChange={e => set('sourceUrl', e.target.value)}
            />

            <Textarea
              label="Third-party content disclosure"
              optional
              rows={3}
              value={form.disclosure}
              placeholder={form.disclosureTouched ? '' : 'Leave as is, or type a new disclosure to replace it'}
              onChange={e => setForm(f => ({ ...f, disclosure: e.target.value, disclosureTouched: true }))}
            />

            <fieldset>
              <legend className="text-label-md font-label font-semibold text-text-primary">Rubrics</legend>
              <p className="mt-0.5 text-body-sm text-text-secondary">
                {accepted ? 'Rubrics already on the book stay. Tick more to add them.' : 'At least one.'}
              </p>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {rubrics.map(r => {
                  const checked = form.rubricIds.includes(r.id)
                  const locked = accepted && initial.rubricIds.includes(r.id)
                  return (
                    <li key={r.id}>
                      <label className={`flex items-center gap-2 rounded-md border px-3 py-2 text-body-sm ${locked ? 'border-border bg-surface-container-low text-text-secondary' : 'border-border hover:border-border-strong cursor-pointer'}`}>
                        <Checkbox id={`rubric-${r.id}`} checked={checked} disabled={locked || busy} onChange={() => toggleRubric(r.id)} aria-label={r.title} />
                        <span>{r.title}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              {fieldError('rubricIds') && <p className="mt-2 text-body-sm text-error">{fieldError('rubricIds')}</p>}
            </fieldset>
          </div>

          <footer className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
            <p className="text-body-sm text-text-muted">{dirty ? `${Object.keys(changes).length} change${Object.keys(changes).length > 1 ? 's' : ''}` : 'No changes yet'}</p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={close}>Cancel</Button>
              <Button type="submit" size="sm" loading={busy} disabled={!dirty}>Save changes</Button>
            </div>
          </footer>
        </form>
      </ModalContent>
    </Modal>
  )
}

export default EditSubmissionDialog
