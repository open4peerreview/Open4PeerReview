import type { Progress } from '@/lib/coordinator/types'
import { formatRelative } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface ReviewProgressProps {
  /** null until the reviewer accepts. */
  progress: Progress | null
  /** For stable "3 days ago" text in previews and tests. */
  now?: Date
  /** Compact drops the rating spread and counts. */
  variant?: 'full' | 'compact'
  className?: string
}

const SPREAD = [
  { key: 'doesNotMeet', label: 'Does not meet', color: 'var(--color-rating-dnm-border)' },
  { key: 'exemplifies', label: 'Exemplifies',   color: 'var(--color-rating-exemplifies-bg)' },
  { key: 'exceeds',     label: 'Exceeds',       color: 'var(--color-rating-exceeds-border)' },
] as const

/**
 * Progress numbers for one review. Never draft text: the contract only gives counts.
 * Replaces the prototype's sentence "Rated 8 / 8. Comments 8. Spread: …".
 */
export function ReviewProgress({ progress, now, variant = 'full', className }: ReviewProgressProps) {
  if (!progress) {
    return <p className={cx('text-body-sm text-text-muted', className)}>No progress until the reviewer accepts.</p>
  }

  const { criteriaRated, criteriaTotal, ratingSpread, commentCount, annotationCount, lastActivityAt } = progress
  const pct = criteriaTotal > 0 ? Math.round((criteriaRated / criteriaTotal) * 100) : 0
  const spreadTotal = ratingSpread.doesNotMeet + ratingSpread.exemplifies + ratingSpread.exceeds

  return (
    <div className={cx('min-w-0', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Criteria rated</p>
        <p className="text-body-sm text-text-primary tabular-nums">
          <span className="font-semibold">{criteriaRated}</span>
          <span className="text-text-muted"> / {criteriaTotal}</span>
        </p>
      </div>
      <div
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high"
        role="progressbar" aria-valuemin={0} aria-valuemax={criteriaTotal} aria-valuenow={criteriaRated}
        aria-label={`${criteriaRated} of ${criteriaTotal} criteria rated`}
      >
        <div className="h-full rounded-full bg-secondary transition-[width] duration-[var(--transition-duration-base)]" style={{ width: `${pct}%` }} />
      </div>

      {variant === 'full' && (
        <>
          {spreadTotal > 0 && (
            <div className="mt-3">
              <div className="flex h-1.5 w-full gap-px overflow-hidden rounded-full" aria-hidden="true">
                {SPREAD.map(s => ratingSpread[s.key] > 0 && (
                  <div key={s.key} style={{ flexGrow: ratingSpread[s.key], backgroundColor: s.color }} />
                ))}
              </div>
              <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-label-sm font-label text-text-secondary">
                {SPREAD.map(s => (
                  <li key={s.key} className="inline-flex items-center gap-1">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                    {s.label} <span className="font-semibold tabular-nums text-text-primary">{ratingSpread[s.key]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-2 text-label-sm font-label text-text-muted">
            {commentCount} comments · {annotationCount} annotations · active {formatRelative(lastActivityAt, now)}
          </p>
        </>
      )}
    </div>
  )
}

export default ReviewProgress
