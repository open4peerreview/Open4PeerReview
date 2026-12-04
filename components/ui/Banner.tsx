import type { ReactNode } from 'react'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export type BannerTone = 'info' | 'success' | 'warning' | 'error' | 'neutral'

export interface BannerProps {
  tone?: BannerTone
  title?: string
  children?: ReactNode
  /** Buttons or links shown on the right (or below on narrow screens). */
  action?: ReactNode
  onDismiss?: () => void
  className?: string
}

const TONES: Record<BannerTone, { box: string; icon: string }> = {
  info:    { box: 'bg-info-container border-info/30 text-text-primary',       icon: 'text-info' },
  success: { box: 'bg-success-container border-success/30 text-text-primary', icon: 'text-success' },
  warning: { box: 'bg-secondary-container/40 border-secondary/40 text-text-primary', icon: 'text-secondary' },
  error:   { box: 'bg-error-container border-error/30 text-on-error-container', icon: 'text-error' },
  neutral: { box: 'bg-surface-container-low border-border text-text-primary',  icon: 'text-text-muted' },
}

function ToneIcon({ tone }: { tone: BannerTone }) {
  if (tone === 'success') {
    return <path d="M5 8.5l2 2 4-4.5" />
  }
  if (tone === 'error' || tone === 'warning') {
    return <><path d="M8 5v3.5" /><circle cx="8" cy="11" r="0.6" fill="currentColor" /></>
  }
  return <><path d="M8 7.5V11" /><circle cx="8" cy="5" r="0.6" fill="currentColor" /></>
}

/**
 * A boxed message inside a page or card: an API error, a notice that came back
 * with a successful result, or a prompt to act ("New submission, check and accept").
 * For a single line of text under an input, use Alert or the input's `error` prop.
 */
export function Banner({ tone = 'info', title, children, action, onDismiss, className }: BannerProps) {
  const t = TONES[tone]
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('flex flex-wrap items-start gap-3 rounded-md border px-4 py-3', t.box, className)}
    >
      <svg
        viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true" className={cx('mt-0.5 h-4 w-4 shrink-0', t.icon)}
      >
        <circle cx="8" cy="8" r="6.25" />
        <ToneIcon tone={tone} />
      </svg>
      <div className="min-w-0 flex-1 text-body-sm">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(title && 'mt-0.5', 'text-text-secondary')}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 rounded-sm p-0.5 text-text-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <svg viewBox="0 0 10 10" fill="none" aria-hidden="true" className="h-3 w-3">
            <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  )
}

export default Banner
