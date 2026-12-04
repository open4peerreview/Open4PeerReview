'use client'

import type { Page } from '@/lib/coordinator/types'
import { Checkbox } from '@/components/ui/Checkbox'
import { pageLabel } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface PageScopePickerProps {
  /** Every page of the book. Empty when pages cannot be chosen (PDF, OLI Torus, single page). */
  pages: Page[]
  /** Selected page urls, or null for the whole book. */
  value: string[] | null
  onChange: (value: string[] | null) => void
  /** Page urls no current reviewer covers; flagged so they are easy to pick. */
  uncovered?: string[]
  error?: string
  disabled?: boolean
}

/** "Whole book" or a set of pages, for Assign and Ask availability. */
export function PageScopePicker({ pages, value, onChange, uncovered = [], error, disabled }: PageScopePickerProps) {
  if (pages.length === 0) {
    return (
      <fieldset>
        <legend className="text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">Pages</legend>
        <p className="mt-2 text-body-sm text-text-muted">Whole book. Pages can’t be chosen for this format.</p>
      </fieldset>
    )
  }

  const whole = value === null
  const selected = new Set(value ?? [])
  const toggle = (url: string) => {
    const next = new Set(selected)
    if (next.has(url)) next.delete(url)
    else next.add(url)
    onChange(pages.filter(p => next.has(p.url)).map(p => p.url))
  }

  return (
    <fieldset disabled={disabled}>
      <legend className="text-label-md font-label font-semibold uppercase tracking-wide text-text-secondary">Pages</legend>

      <div role="radiogroup" aria-label="Page scope" className="mt-2 inline-flex rounded-md border border-border bg-surface-container-low p-0.5">
        {[{ id: 'whole', label: 'Whole book' }, { id: 'some', label: 'Choose pages' }].map(opt => {
          const active = opt.id === 'whole' ? whole : !whole
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(opt.id === 'whole' ? null : (uncovered.length ? uncovered : []))}
              className={cx(
                'rounded-sm px-3 py-1 text-body-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                active ? 'bg-surface-card font-semibold text-text-primary shadow-1' : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {opt.label}
            </button>
          )
        })}
      </div>

      {!whole && (
        <ul className="mt-3 max-h-48 overflow-y-auto rounded-md border border-border">
          {pages.map((p, i) => {
            const id = `page-${i}`
            const isUncovered = uncovered.includes(p.url)
            return (
              <li key={p.url} className="border-b border-border last:border-b-0">
                <label htmlFor={id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-container-low">
                  <Checkbox id={id} checked={selected.has(p.url)} onChange={() => toggle(p.url)} />
                  <span className="min-w-0 flex-1 truncate text-body-sm text-text-primary" title={p.url}>
                    {pageLabel(p)}
                    {i === 0 && <span className="ml-2 text-text-muted">main link</span>}
                  </span>
                  {isUncovered && <span className="shrink-0 rounded-sm bg-secondary-container/60 px-1.5 py-px text-label-sm font-label text-on-secondary-container">Not covered</span>}
                </label>
              </li>
            )
          })}
        </ul>
      )}
      {!whole && (
        <p className="mt-1.5 text-body-sm text-text-muted">{selected.size} of {pages.length} pages selected</p>
      )}
      {error && <p role="alert" className="mt-1.5 text-body-sm text-error">{error}</p>}
    </fieldset>
  )
}

export default PageScopePicker
