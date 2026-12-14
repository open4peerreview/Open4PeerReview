import type { CycleEvent, EventType } from '@/lib/coordinator/types'
import { Banner } from '@/components/ui/Banner'
import { formatDay } from './coordinatorFormat'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

type Kind = 'submission' | 'assign' | 'reviewer' | 'contact' | 'decision' | 'end'

/** The words for the submission fields the contract logs (SubmissionChanges and the mock's keys). */
const FIELD_LABELS: Record<string, string> = {
  title: 'the title',
  authors: 'the authors',
  subjectMatter: 'the subject area',
  license: 'the license',
  disclosure: 'the third-party disclosure',
  thirdPartyDisclosure: 'the third-party disclosure',
  sourceUrl: 'the link',
  rubricIds: 'the rubrics',
}

const EVENTS: Record<EventType, { kind: Kind; text: (e: CycleEvent) => string }> = {
  submission_received:  { kind: 'submission', text: () => 'submitted the book' },
  author_set:           { kind: 'submission', text: e => `set the author${e.change?.to ? ` to ${e.change.to}` : ''}` },
  submission_edited:    { kind: 'submission', text: e => {
    const c = e.change
    if (!c) return 'changed the submission'
    const field = FIELD_LABELS[c.field] ?? c.field
    if (c.from && c.to) return `changed ${field} from “${c.from}” to “${c.to}”`
    if (c.to) return `set ${field} to “${c.to}”`
    if (c.from) return `cleared ${field} (was “${c.from}”)`
    return `changed ${field}`
  } },
  submission_accepted:  { kind: 'decision',   text: () => 'accepted the submission' },
  availability_asked:   { kind: 'contact',    text: e => `asked ${e.reviewerName ?? 'reviewers'} about availability` },
  reviewer_assigned:    { kind: 'assign',     text: e => `assigned ${e.reviewerName ?? 'a reviewer'}` },
  assignment_accepted:  { kind: 'reviewer',   text: () => 'accepted the review' },
  assignment_declined:  { kind: 'reviewer',   text: () => 'declined the review' },
  reviewer_removed:     { kind: 'assign',     text: e => `removed ${e.reviewerName ?? 'a reviewer'}` },
  // reviewerName is the reviewer taken off; change.to is the one who takes over.
  reviewer_reassigned:  { kind: 'assign',     text: e => `reassigned ${e.reviewerName ? `${e.reviewerName}’s work` : 'the work'} to ${e.change?.to ?? 'another reviewer'}` },
  due_date_changed:     { kind: 'assign',     text: e => {
    const name = e.reviewerName ? `${e.reviewerName}’s ` : ''
    if (e.change?.to) return `moved ${name}due date to ${formatDay(e.change.to)}${e.change.from ? ` (was ${formatDay(e.change.from)})` : ''}`
    return `removed ${name}due date${e.change?.from ? ` (was ${formatDay(e.change.from)})` : ''}`
  } },
  check_in_sent:        { kind: 'contact',    text: e => `checked in with ${e.reviewerName ?? 'the reviewer'}` },
  reminder_sent:        { kind: 'contact',    text: e => `reminded ${e.reviewerName ?? 'the reviewer'}` },
  author_reminded:      { kind: 'contact',    text: () => 'reminded the author' },
  review_submitted:     { kind: 'reviewer',   text: () => 'submitted a review' },
  review_released:      { kind: 'decision',   text: e => `released ${e.reviewerName ? `${e.reviewerName}'s` : 'a'} review` },
  review_returned:      { kind: 'decision',   text: e => `returned ${e.reviewerName ? `${e.reviewerName}'s` : 'a'} review` },
  assignment_cancelled: { kind: 'end',        text: e => `cancelled ${e.reviewerName ? `${e.reviewerName}'s` : 'open'} work` },
  cycle_closed:         { kind: 'end',        text: () => 'closed the cycle' },
}

const DOT: Record<Kind, string> = {
  submission: 'bg-surface-container-high border-border-strong',
  assign:     'bg-status-assigned-bg border-status-assigned-text/40',
  reviewer:   'bg-status-in-progress-bg border-status-in-progress-text/40',
  contact:    'bg-surface-card border-border-strong',
  decision:   'bg-status-review-submitted-bg border-status-review-submitted-text/40',
  end:        'bg-error-container border-error/40',
}

export interface CycleHistoryPanelProps {
  /** null when no book is open. */
  bookTitle: string | null
  events: CycleEvent[] | null
  loading?: boolean
  error?: string | null
}

function dayKey(at: string) {
  return new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * The right panel: who did what on the open book, newest first, grouped by day.
 * Replaces ActivityFeedPlaceholder. Never holds review content.
 */
export function CycleHistoryPanel({ bookTitle, events, loading = false, error = null }: CycleHistoryPanelProps) {
  const groups: { day: string; items: CycleEvent[] }[] = []
  for (const e of events ?? []) {
    const day = dayKey(e.at)
    const last = groups[groups.length - 1]
    if (last?.day === day) last.items.push(e)
    else groups.push({ day, items: [e] })
  }

  return (
    <div className="flex h-full flex-col gap-4 p-5">
      <header>
        <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">History</p>
        {bookTitle && <h2 className="mt-1 font-heading text-title-md text-text-primary leading-snug">{bookTitle}</h2>}
      </header>

      {!bookTitle ? (
        <p className="text-body-sm text-text-muted">Open a book to see who did what, and when.</p>
      ) : error ? (
        <Banner tone="error">{error}</Banner>
      ) : loading ? (
        <ul className="flex flex-col gap-4" aria-busy="true" aria-label="Loading history">
          {[0, 1, 2].map(i => (
            <li key={i} className="flex gap-3">
              <span className="mt-1 h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-surface-container-high" />
              <span className="flex-1 space-y-1.5">
                <span className="block h-3 w-4/5 animate-pulse rounded-sm bg-surface-container-high" />
                <span className="block h-2.5 w-1/3 animate-pulse rounded-sm bg-surface-container-high" />
              </span>
            </li>
          ))}
        </ul>
      ) : groups.length === 0 ? (
        <p className="text-body-sm text-text-muted">Nothing has happened on this book yet.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map(g => (
            <section key={g.day}>
              <h3 className="mb-2 text-label-sm font-label font-semibold text-text-muted">{g.day}</h3>
              <ol className="relative flex flex-col gap-3 border-l border-border pl-4">
                {g.items.map(e => {
                  const def = EVENTS[e.type]
                  return (
                    <li key={e.id} className="relative">
                      <span aria-hidden="true" className={cx('absolute -left-[21.5px] top-1.5 h-2.5 w-2.5 rounded-full border', DOT[def.kind])} />
                      <p className="text-body-sm text-text-primary">
                        <span className="font-semibold">{e.actorName}</span> {def.text(e)}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-label-sm font-label text-text-muted">
                        <time dateTime={e.at}>{new Date(e.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time>
                        {e.rubric && <span className="rounded-sm bg-surface-container px-1.5 py-px text-text-secondary">{e.rubric.title}</span>}
                      </p>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

export default CycleHistoryPanel
