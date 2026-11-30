'use client'

import { useMemo, useState, type ReactNode } from 'react'
import type {
  ApiError, AttentionReason, BookRubric, CycleEvent, Dashboard, HomeReviewerWork, ReviewerCandidate,
} from '@/lib/coordinator/types'
import { ATTENTION_REASONS, ASSIGNMENT_STATES } from '@/lib/coordinator/types'
import { AssignmentStateBadge } from '@/components/ui/AssignmentStateBadge'
import { AttentionBadge } from '@/components/ui/AttentionBadge'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { DataTable } from '@/components/ui/DataTable'
import { RubricAssignments } from '@/app/coordinator/components/RubricAssignments'
import { BookActionBar } from '@/app/coordinator/components/BookActionBar'
import { CycleHistoryPanel } from '@/app/coordinator/components/CycleHistoryPanel'
import { AssignReviewerDialog, type CandidateFilters } from '@/app/coordinator/components/AssignReviewerDialog'
import { CollegeSwitcher } from '@/app/coordinator/components/CollegeSwitcher'
import { TrainingDateCell } from '@/app/coordinator/components/TrainingDateCell'
import { compensationSummary, formatDate } from '@/app/coordinator/components/coordinatorFormat'

interface Props {
  dashboard: Dashboard
  history: CycleEvent[]
  candidates: ReviewerCandidate[]
  homeWork: HomeReviewerWork[]
}

function Section({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-border pt-8">
      <h2 className="font-heading text-heading-sm text-text-primary">{title}</h2>
      <p className="mt-1 max-w-2xl text-body-sm text-text-secondary">{note}</p>
      <div className="mt-5">{children}</div>
    </section>
  )
}

const SECTIONS = [
  ['badges', 'Badges'], ['banners', 'Banners'], ['rubric', 'Rubric and reviewers'], ['book-actions', 'Book actions'],
  ['history', 'History panel'], ['assign', 'Assign dialog'], ['switcher', 'College switcher'], ['members', 'Members tables'],
] as const

/** Dev-only gallery: every new coordinator component, on the contract's sample data. */
export function CoordinatorUiPreview({ dashboard, history, candidates, homeWork }: Props) {
  const [log, setLog] = useState<string | null>(null)
  const [assignOpen, setAssignOpen] = useState(false)
  const [filters, setFilters] = useState<CandidateFilters>({})
  const [assignError, setAssignError] = useState<ApiError | null>(null)
  const [pressed, setPressed] = useState<AttentionReason[]>(['overdue'])
  const [college, setCollege] = useState(dashboard.institution)

  const books = dashboard.books
  const showcase = books.find(b => b.id === 'doc-active') ?? books[0]
  const fresh = books.find(b => !b.acceptedAt)
  const closed = books.find(b => b.closedAt)
  const assignRubric: BookRubric | undefined = showcase?.rubrics[0]
  const switchable = dashboard.switchableInstitutions.length > 1
    ? dashboard.switchableInstitutions
    : [dashboard.institution, ...dashboard.allInstitutions.filter(i => i.id !== dashboard.institution.id)]

  const shownCandidates = useMemo(() => candidates.filter(c => {
    const t = filters.text?.toLowerCase()
    if (t && ![c.person.name, c.person.email, ...c.expertiseTags].some(s => s.toLowerCase().includes(t))) return false
    if (filters.institutionId && c.person.institution?.id !== filters.institutionId) return false
    if (filters.discipline && c.primaryDiscipline !== filters.discipline) return false
    if (filters.specializationId && !c.rubricSpecializations.some(r => r.id === filters.specializationId)) return false
    return true
  }), [candidates, filters])
  const disciplines = [...new Set(candidates.map(c => c.primaryDiscipline).filter((d): d is string => !!d))]

  return (
    <div className="mx-auto flex max-w-6xl gap-10 px-6 py-10">
      <nav aria-label="Sections" className="sticky top-6 hidden h-fit w-44 shrink-0 lg:block">
        <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Coordinator UI</p>
        <ul className="mt-3 flex flex-col gap-1">
          {SECTIONS.map(([id, label]) => (
            <li key={id}><a href={`#${id}`} className="text-body-sm text-text-secondary hover:text-text-primary">{label}</a></li>
          ))}
        </ul>
      </nav>

      <main className="min-w-0 flex-1 space-y-10">
        <header>
          <p className="text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted">Dev preview · sample data</p>
          <h1 className="mt-1 font-heading text-heading-lg text-text-primary">Coordinator Dashboard components</h1>
          <p className="mt-2 max-w-2xl text-body-md text-text-secondary">
            New and redesigned components for Release 1 (#36). Buttons here only log what they would call.
          </p>
          {log && <Banner tone="info" className="mt-4" onDismiss={() => setLog(null)}>{log}</Banner>}
        </header>

        <Section id="badges" title="Badges" note="AssignmentStateBadge: one reviewer on one rubric (StatusBadge stays for the rubric). AttentionBadge: why something needs the coordinator, as a label or a filter toggle.">
          <div className="flex flex-wrap gap-2">{ASSIGNMENT_STATES.map(s => <AssignmentStateBadge key={s} state={s} />)}</div>
          <div className="mt-4 flex flex-wrap gap-2">{ATTENTION_REASONS.map(r => <AttentionBadge key={r} reason={r} />)}</div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-body-sm text-text-muted">Filter:</span>
            {ATTENTION_REASONS.map(r => (
              <AttentionBadge
                key={r}
                reason={r}
                count={books.filter(b => b.attention.includes(r)).length}
                pressed={pressed.includes(r)}
                onClick={() => setPressed(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r])}
              />
            ))}
          </div>
        </Section>

        <Section id="banners" title="Banners" note="Errors and notices from the API, and prompts to act. Alert stays for one line under an input.">
          <div className="flex flex-col gap-3">
            <Banner tone="error" title="This action no longer fits">The review was already released. Reload to see the current state.</Banner>
            <Banner tone="success" onDismiss={() => {}}>Reviewer assigned.</Banner>
            <Banner tone="warning" title="Reviewer assigned, but the invitation email was not sent">Send it from your own email, or try again later.</Banner>
            <Banner tone="info" action={<Button size="sm" variant="secondary">Open</Button>}>2 reviews are ready to screen.</Banner>
          </div>
        </Section>

        {showcase && assignRubric && (
          <Section id="rubric" title="Rubric and reviewers" note="RubricAssignments + AssignmentRow + ReviewProgress. Every reviewer of a rubric, with state, attention, due date, pages, payment, training and progress numbers, and the actions that fit the state.">
            <div className="rounded-lg border border-border bg-surface-card px-5 shadow-1 divide-y divide-border">
              {showcase.rubrics.map(r => (
                <RubricAssignments
                  key={r.rubricId}
                  rubric={r}
                  managingInstitution={dashboard.institution}
                  bookPages={showcase.pages}
                  canAssign={!!showcase.acceptedAt}
                  onAssign={() => { setAssignError(null); setAssignOpen(true) }}
                  onAction={(action, a) => setLog(`${action} → ${a.reviewer.name} (${a.assignmentId})`)}
                />
              ))}
            </div>
          </Section>
        )}

        <Section id="book-actions" title="Book actions" note="BookActionBar: the footer of a book card. New submission, open cycle, closed cycle.">
          <div className="flex flex-col gap-4">
            {[fresh, showcase, closed].filter(Boolean).map(b => (
              <div key={b!.id}>
                <p className="mb-1.5 text-label-sm font-label text-text-muted">{b!.title}</p>
                <BookActionBar book={b!} onAction={(action, book) => setLog(`${action} → ${book.title}`)} />
              </div>
            ))}
          </div>
        </Section>

        <Section id="history" title="History panel" note="CycleHistoryPanel replaces ActivityFeedPlaceholder in the right column.">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-surface-card"><CycleHistoryPanel bookTitle={showcase?.title ?? null} events={history} /></div>
            <div className="rounded-lg border border-border bg-surface-card"><CycleHistoryPanel bookTitle={showcase?.title ?? null} events={null} loading /></div>
            <div className="rounded-lg border border-border bg-surface-card"><CycleHistoryPanel bookTitle={null} events={null} /></div>
          </div>
        </Section>

        {showcase && assignRubric && (
          <Section id="assign" title="Assign dialog" note="AssignReviewerDialog with ReviewerCandidateCard, PageScopePicker and CompensationFields. Pick someone from another college to see payment.">
            <div className="flex gap-3">
              <Button onClick={() => { setAssignError(null); setAssignOpen(true) }}>Open Assign</Button>
              <Button variant="secondary" onClick={() => { setAssignError({ code: 'VALIDATION', field: 'dueAt', message: 'Choose today or a later date.' }); setAssignOpen(true) }}>
                Open with a field error
              </Button>
            </div>
            <AssignReviewerDialog
              key={String(assignOpen)}
              open={assignOpen}
              onClose={() => setAssignOpen(false)}
              book={showcase}
              rubric={assignRubric}
              managingInstitution={dashboard.institution}
              candidates={shownCandidates}
              filters={filters}
              onFiltersChange={setFilters}
              disciplines={disciplines}
              rubrics={dashboard.rubrics}
              institutions={dashboard.allInstitutions}
              error={assignError}
              onAssign={input => { setAssignOpen(false); setLog(`assignReviewer ${JSON.stringify(input)}`) }}
              onAskAvailability={({ people, pages, dueAt }) => { setAssignOpen(false); setLog(`mailto (BCC ${people.map(p => p.person.email).join(', ')}) + logContact availability_asked, pages ${pages ? pages.length : 'all'}, due ${dueAt ?? 'none'}`) }}
            />
          </Section>
        )}

        <Section id="switcher" title="College switcher" note="CollegeSwitcher sits at the top of the sidebar when someone can manage more than one college.">
          <div className="w-60 rounded-lg border border-border bg-surface-card p-4">
            <CollegeSwitcher current={college} options={switchable} accessLabel="District" onSwitch={i => { setCollege(i); setLog(`getDashboard(${i.id})`) }} />
          </div>
        </Section>

        <Section id="members" title="Members tables" note="DataTable + TrainingDateCell. The same table serves Members, work for other colleges, All colleges and Access.">
          <DataTable
            caption="Reviewers at this college"
            rows={dashboard.reviewers}
            rowKey={r => r.person.id}
            empty="No reviewers at this college yet."
            columns={[
              { id: 'who', header: 'Reviewer', cell: r => <><p className="font-semibold">{r.person.name}</p><p className="text-text-muted">{r.person.email}</p></> },
              { id: 'hub', header: 'Hub training', cell: r => <TrainingDateCell label={`Hub training for ${r.person.name}`} value={r.hubCompletedOn} onSave={v => setLog(`recordTraining hub ${r.person.name} → ${v ?? 'cleared'}`)} /> },
              ...dashboard.rubrics.slice(0, 3).map(rb => ({
                id: rb.id,
                header: rb.title,
                cell: (r: Dashboard['reviewers'][number]) => {
                  const t = r.rubrics.find(x => x.rubric.id === rb.id)
                  return <TrainingDateCell label={`${rb.title} training for ${r.person.name}`} value={t?.completedOn ?? null} onSave={v => setLog(`recordTraining ${rb.title} ${r.person.name} → ${v ?? 'cleared'}`)} />
                },
              })),
            ]}
          />
          <h3 className="mb-3 mt-8 font-heading text-title-lg text-text-primary">Work for other colleges</h3>
          <DataTable
            caption="Work for other colleges"
            rows={homeWork}
            rowKey={w => w.assignmentId}
            empty="None of your reviewers work for another college."
            columns={[
              { id: 'who', header: 'Reviewer', cell: w => w.reviewer.name },
              { id: 'for', header: 'For', cell: w => w.forInstitution.name },
              { id: 'book', header: 'Book · rubric', cell: w => <><p>{w.resourceTitle}</p><p className="text-text-muted">{w.rubric.title}</p></> },
              { id: 'dates', header: 'Assigned → completed', cell: w => <>{formatDate(w.assignedAt)} → {w.completedAt ? formatDate(w.completedAt) : <span className="text-text-muted">open</span>}</> },
              { id: 'pay', header: 'Payment', cell: w => compensationSummary(w.compensation) ?? '—' },
            ]}
          />
        </Section>
      </main>
    </div>
  )
}

export default CoordinatorUiPreview
