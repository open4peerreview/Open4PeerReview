import { createClient } from '@/lib/supabase/server'
import { getCoordinatorDashboardData } from '@/lib/supabase/queries'
import { EXPERT_DOMAIN_LABELS } from '@/types'
import type { ExpertDomain } from '@/types'
import { getHostname } from '@/lib/oer-platform'
import { DataTable } from '@/components/ui/DataTable'
import { EmptyState } from '@/components/ui/EmptyState'

// The Members page as it existed before the contract, moved out of
// CoordinatorDashboard so the dashboard can read from the coordinator API
// contract while this section keeps its own Supabase query. Part 8 (#42) shows
// the contract's reviewers and their work for other colleges in MembersTables;
// this file is kept for the "Submitted domains" table, which the contract does
// not carry (`sections={['domains']}`), and for the full page where nothing
// else is available. This file must not import the coordinator contract.

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

const NONE = <span className="text-text-muted">—</span>

function sentenceCase(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The first three as chips, then how many more. */
function Tags({ labels }: { labels: string[] }) {
  if (labels.length === 0) return NONE
  return (
    <span className="flex flex-wrap items-center gap-1">
      {labels.slice(0, 3).map(label => (
        <span key={label} className="rounded-full bg-surface-container-high px-2 py-0.5 text-label-sm font-label text-text-secondary">{label}</span>
      ))}
      {labels.length > 3 && <span className="text-label-sm font-label text-text-muted">+{labels.length - 3} more</span>}
    </span>
  )
}

export type MembersSectionPart = 'members' | 'domains'

export async function MembersSection({ sections = ['members', 'domains'] }: { sections?: MembersSectionPart[] } = {}) {
  const supabase = await createClient()
  let data: Awaited<ReturnType<typeof getCoordinatorDashboardData>>
  try {
    data = await getCoordinatorDashboardData(supabase)
  } catch {
    // Signed out, or the database is unreachable: the dashboard still renders
    // (the page's own checks handle redirects); Members just has nothing to show.
    return null
  }
  const { institution, members, memberDocs, rubrics } = data
  if (!institution) return null

  const memberName = new Map(members.map(m => [m.id, m.display_name ?? m.email]))
  const domainMap = new Map<string, { host: string; platform: string; count: number; submitters: Set<string>; last: string }>()
  for (const d of memberDocs) {
    const host = d.source_url ? getHostname(d.source_url) : null
    if (!host) continue
    const row = domainMap.get(host) ?? { host, platform: d.platform ?? 'Other', count: 0, submitters: new Set<string>(), last: d.created_at }
    row.count++
    row.submitters.add(memberName.get(d.author_id) ?? 'Unknown')
    if (d.created_at > row.last) row.last = d.created_at
    domainMap.set(host, row)
  }
  const domains = [...domainMap.values()].sort((a, b) => b.count - a.count || a.host.localeCompare(b.host))
  const rubricMap = new Map(rubrics.map(r => [r.id, r.title]))

  return (
    <section>
      {sections.includes('members') && (
        members.length === 0 ? (
          <EmptyState message={`No other members at ${institution} yet.`} />
        ) : (
          <DataTable
            caption={`Members of ${institution}`}
            rows={members}
            rowKey={m => m.id}
            columns={[
              { id: 'name', header: 'Name', cell: m => m.display_name ? <span className="font-semibold">{m.display_name}</span> : NONE },
              { id: 'email', header: 'Email', cell: m => m.email },
              { id: 'roles', header: 'Roles', cell: m => <Tags labels={((m.roles ?? []) as string[]).map(sentenceCase)} /> },
              { id: 'type', header: 'Reviewer type', cell: m => m.reviewer_type ? sentenceCase(m.reviewer_type.replace('_', ' ')) : NONE },
              { id: 'expertise', header: 'Expertise', cell: m => <Tags labels={((m.expertise_tags ?? []) as string[]).map(t => EXPERT_DOMAIN_LABELS[t as ExpertDomain] ?? t)} /> },
              { id: 'rubrics', header: 'Rubric expertise', cell: m => <Tags labels={((m.rubric_specializations ?? []) as string[]).map(id => rubricMap.get(id) ?? id)} /> },
              { id: 'joined', header: 'Joined', cell: m => m.created_at ? <span className="whitespace-nowrap">{formatDate(m.created_at)}</span> : NONE },
            ]}
          />
        )
      )}

      {sections.includes('domains') && (
        <>
          <h2 className={`${sections.includes('members') ? 'mt-10 ' : ''}font-heading text-title-lg text-text-primary`}>Submitted domains</h2>
          <p className="mt-1 mb-4 text-body-sm text-text-secondary">Every site members of {institution} have submitted OER from.</p>
          {domains.length === 0 ? (
            <EmptyState message="No links submitted yet." />
          ) : (
            <DataTable
              caption={`Sites members of ${institution} submitted from`}
              rows={domains}
              rowKey={d => d.host}
              columns={[
                { id: 'domain', header: 'Domain', cell: d => <span className="font-semibold">{d.host}</span> },
                { id: 'platform', header: 'Platform', cell: d => d.platform },
                { id: 'count', header: 'Submissions', align: 'right', cell: d => <span className="tabular-nums">{d.count}</span> },
                { id: 'by', header: 'Submitted by', cell: d => [...d.submitters].join(', ') },
                { id: 'last', header: 'Last submitted', cell: d => <span className="whitespace-nowrap">{formatDate(d.last)}</span> },
              ]}
            />
          )}
        </>
      )}
    </section>
  )
}
