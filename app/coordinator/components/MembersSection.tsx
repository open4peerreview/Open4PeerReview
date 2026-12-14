import { createClient } from '@/lib/supabase/server'
import { getCoordinatorDashboardData } from '@/lib/supabase/queries'
import { EXPERT_DOMAIN_LABELS } from '@/types'
import type { ExpertDomain } from '@/types'
import { getHostname } from '@/lib/oer-platform'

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
      {!sections.includes('members') ? null : members.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-slate-200 py-10 text-center">
          <p className="text-sm text-slate-500">No other members found for {institution}.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50">
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Name</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Email</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Roles</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Reviewer type</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Expertise</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Rubric expertise</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {members.map(m => {
                const roles: string[] = (m.roles ?? []) as string[]
                const tags: string[] = (m.expertise_tags ?? []) as string[]
                const specializations: string[] = (m.rubric_specializations ?? []) as string[]
                return (
                  <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {m.display_name ?? <span className="text-slate-400 italic">—</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{m.email}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {roles.length > 0 ? roles.map(r => (
                          <span key={r} className="text-xs capitalize px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {r}
                          </span>
                        )) : <span className="text-slate-400 text-xs italic">none</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-500 capitalize text-xs">
                      {m.reviewer_type?.replace('_', ' ') ?? <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {tags.slice(0, 3).map(t => (
                          <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
                            {EXPERT_DOMAIN_LABELS[t as ExpertDomain] ?? t}
                          </span>
                        ))}
                        {tags.length > 3 && (
                          <span className="text-xs text-slate-400">+{tags.length - 3} more</span>
                        )}
                        {tags.length === 0 && <span className="text-slate-300 text-xs">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {specializations.slice(0, 3).map(id => {
                          const title = rubricMap.get(id) ?? id
                          return (
                            <span key={id} className="text-xs px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-100">
                              {title}
                            </span>
                          )
                        })}
                        {specializations.length > 3 && (
                          <span className="text-xs text-slate-400">+{specializations.length - 3} more</span>
                        )}
                        {specializations.length === 0 && <span className="text-slate-300 text-xs">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-400 text-xs whitespace-nowrap">
                      {m.created_at ? formatDate(m.created_at) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {sections.includes('domains') && <>
      <h2 className={`${sections.includes('members') ? 'mt-10' : ''} font-heading text-title-lg text-text-primary`}>Submitted domains</h2>
      <p className="mt-1 mb-4 text-body-sm text-text-secondary">Every site members of {institution} have submitted OER from.</p>
      {domains.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-slate-200 py-10 text-center">
          <p className="text-sm text-slate-500">No OER URLs submitted yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50">
                {['Domain', 'Platform', 'Submissions', 'Submitted by', 'Last submitted'].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {domains.map(d => (
                <tr key={d.host} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 font-medium text-slate-900">{d.host}</td>
                  <td className="px-4 py-3 text-slate-600">{d.platform}</td>
                  <td className="px-4 py-3 text-slate-600">{d.count}</td>
                  <td className="px-4 py-3 text-slate-500">{[...d.submitters].join(', ')}</td>
                  <td className="px-4 py-3 text-slate-400 text-xs whitespace-nowrap">{formatDate(d.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>}
    </section>
  )
}
