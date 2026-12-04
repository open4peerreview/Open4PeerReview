'use client'

import { useEffect, useRef, useState } from 'react'
import type { Institution } from '@/lib/coordinator/types'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface CollegeSwitcherProps {
  current: Institution
  /** In name order. The switcher is hidden by the caller when there is only one. */
  options: Institution[]
  onSwitch: (institution: Institution) => void
  /** "District" or "Coordinator", shown above the name. */
  accessLabel?: string
  disabled?: boolean
}

/**
 * Top of the sidebar for people who manage more than one college. Shows which
 * college the dashboard is on, so a district account never acts on the wrong one.
 */
export function CollegeSwitcher({ current, options, onSwitch, accessLabel = 'College', disabled }: CollegeSwitcherProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(v => !v)}
        className={cx(
          'flex w-full items-center gap-3 rounded-md border bg-surface-card px-3 py-2 text-left transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60',
          open ? 'border-border-strong' : 'border-border hover:border-border-strong',
        )}
      >
        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-role-coordinator text-label-md font-label font-semibold text-on-primary">
          {current.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">{accessLabel}</span>
          <span className="block truncate text-body-sm font-semibold text-text-primary">{current.name}</span>
        </span>
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4 shrink-0 text-text-muted">
          <path d="M5 6.5L8 3.5l3 3M5 9.5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Switch college"
          className="absolute left-0 right-0 top-full z-[var(--z-popover)] mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-surface-card py-1 shadow-3"
        >
          {options.map(inst => {
            const active = inst.id === current.id
            return (
              <li key={inst.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => { setOpen(false); if (!active) onSwitch(inst) }}
                  className={cx(
                    'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-body-sm transition-colors',
                    active ? 'bg-surface-container font-semibold text-text-primary' : 'text-text-secondary hover:bg-surface-container-low hover:text-text-primary',
                  )}
                >
                  <span className="truncate">{inst.name}</span>
                  {active && (
                    <svg viewBox="0 0 12 12" fill="none" aria-hidden="true" className="h-3 w-3 shrink-0"><path d="M2 6.2l2.5 2.5L10 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default CollegeSwitcher
