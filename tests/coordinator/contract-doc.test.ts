// Keeps docs/coordinator/api-contract.md, the types, the mock and the existing components in step.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { CoordinatorReviewCardProps } from '../../app/coordinator/components/CoordinatorReviewCard'
import type { DraftCardProps } from '../../components/patterns/DraftCard'
import { getCoordinatorApi } from '../../lib/coordinator'
import { createMockApi } from '../../lib/coordinator/mock'
import { createFixtures } from '../../lib/coordinator/mock/fixtures'
import type { ModelData } from '../../lib/coordinator/model'
import { ASSIGNMENT_STATES, ATTENTION_REASONS, ERROR_CODES, RUBRIC_STATUSES, TABS, type Book, type Draft } from '../../lib/coordinator/types'

const root = path.resolve(__dirname, '../..')
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8')
const doc = read('docs/coordinator/api-contract.md')
const section = (title: string) => {
  const parts = doc.split(/^(#{2,3} .+)$/m)
  const i = parts.findIndex((p) => p.replace(/^#+ /, '') === title)
  if (i < 0) throw new Error(`No section "${title}"`)
  return parts[i + 1]
}
const firstCells = (title: string) => [...section(title).matchAll(/^\| `([\w-]+)`/gm)].map((m) => m[1])
const sorted = (a: readonly string[]) => [...a].sort()
const TABLES = ['Reads', 'Writes', 'District functions', 'Reviewer functions']

describe('contract document', () => {
  it('lists exactly the functions in api.ts and in the mock', () => {
    const inDoc = TABLES.flatMap(firstCells)
    const inApi = [...read('lib/coordinator/api.ts').matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1])
    expect(sorted(inDoc)).toEqual(sorted(inApi))
    expect(sorted(Object.keys(createMockApi()))).toEqual(sorted(inApi))
    expect(inApi).toHaveLength(22)
  })
  it.each([['Assignment', ASSIGNMENT_STATES], ['Rubric', RUBRIC_STATUSES], ['Tab', TABS], ['Attention', ATTENTION_REASONS], ['Errors', ERROR_CODES]] as const)(
    'lists exactly the %s values', (title, values) => { expect(sorted(firstCells(title))).toEqual(sorted(values)) })
  it('covers every story ST-1 to ST-21 except ST-13 and ST-15', () => {
    const named = new Set([...TABLES.map(section).join('\n').matchAll(/ST-(\d+)/g)].map((m) => Number(m[1])))
    // ST-13 is notices, ST-15 is the sign-up screen.
    for (let n = 1; n <= 21; n++) expect([n, named.has(n)]).toEqual([n, n !== 13 && n !== 15])
  })
  it('points at sample data that exists', () => {
    const db = createFixtures()
    const ids = new Set([...db.docs, ...db.assignments].map((x) => x.id))
    const named = [...section('Sample data').matchAll(/`([\w-]+)`/g)].map((m) => m[1]).filter((x) => /^(doc|as)-/.test(x))
    expect(named.length).toBeGreaterThan(12)
    for (const id of named) expect(ids).toContain(id)
  })
  it('names only components and files that exist', () => {
    const names = [...section('Existing code to reuse').matchAll(/`([A-Z]\w+)`/g)].map((m) => m[1])
    const all = ['app', 'components', 'types'].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(d, String(f))).filter((f) => /\.tsx?$/.test(f))).map(read).join('\n')
    expect(names.length).toBeGreaterThan(15)
    for (const n of names) expect([n, new RegExp(`export (default )?(async )?(function|const|interface|type) ${n}\\b`).test(all)]).toEqual([n, true])
    expect(fs.existsSync(path.join(root, 'app/coordinator/review/[documentId]/page.tsx'))).toBe(true)
  })
})

describe('fits the existing system', () => {
  it('a Book can be given to the existing card as it is', () => { expectTypeOf<Book>().toExtend<CoordinatorReviewCardProps>() })
  it('a Draft can be given to the existing draft card', () => { expectTypeOf<Draft>().toExtend<Omit<DraftCardProps, 'onContinue' | 'onDelete'>>() })
  it('uses the words of the existing badge', () => {
    const badge = read('components/ui/StatusBadge.tsx')
    for (const s of RUBRIC_STATUSES) expect(badge).toMatch(new RegExp(`'?${s}'?:`))
  })
  it('uses the existing tab ids', () => {
    const dash = read('app/coordinator/components/CoordinatorDashboardClient.tsx')
    for (const t of TABS.filter((x) => x !== 'closed')) expect(dash).toContain(`id: '${t}'`)
  })
})

describe('sample data', () => {
  const db: ModelData = createFixtures()
  it('has valid references and no real email domain', () => {
    const ids = (a: { id: string }[]) => new Set(a.map((x) => x.id))
    for (const list of [db.docs, db.assignments, db.users, db.grants, db.institutions, db.rubrics]) expect(ids(list).size).toBe(list.length)
    for (const d of db.docs) { expect(ids(db.users)).toContain(d.authorId); expect(ids(db.users)).toContain(d.submittedById); expect(ids(db.institutions)).toContain(d.managingId); for (const r of d.rubricIds) expect(ids(db.rubrics)).toContain(r) }
    for (const a of db.assignments) {
      const d = db.docs.find((x) => x.id === a.docId)!
      expect(d.rubricIds).toContain(a.rubricId)
      for (const p of a.pages ?? []) expect(d.pages.map((x) => x.url)).toContain(p)
    }
    for (const g of db.grants) expect((g.institutionId === null) !== (g.districtId === null)).toBe(true)
    for (const m of JSON.stringify(db).matchAll(/[\w.]+@([\w.]+)/g)) expect(m[1]).toBe('example.test')
  })
  it('never holds a state its own rules forbid', () => {
    const started = ['in_progress', 'returned', 'submitted', 'released']
    const seen = new Set<string>()
    for (const a of db.assignments) {
      const d = db.docs.find((x) => x.id === a.docId)!
      if (started.includes(a.state)) expect(a.startedAt).not.toBeNull()
      expect(a.acceptedAt !== null).toBe(a.progress !== null)
      expect(a.releasedAt !== null).toBe(a.state === 'released')
      expect(a.endedAt !== null).toBe(['declined', 'removed', 'cancelled'].includes(a.state))
      expect(d.acceptedAt).not.toBeNull()
      if (d.pages.length === 0) expect(a.pages).toBeNull()
      expect(a.reviewer.email).not.toBe(d.authorEmail ?? db.users.find((u) => u.id === d.authorId)!.email)
      expect(a.compensation !== null).toBe(a.reviewer.institutionId !== d.managingId)
      if (a.compensation?.paidBy === 'home_institution') expect(a.compensation.homeApproval).not.toBeNull()
      const key = `${a.reviewer.email} ${d.id} ${a.rubricId}`
      if (a.state !== 'declined') { expect(seen).not.toContain(key); seen.add(key) }
      const s = a.progress?.ratingSpread
      // One criterion can have several levels.
      if (s && a.progress) { expect(s.doesNotMeet + s.exemplifies + s.exceeds).toBeGreaterThanOrEqual(a.progress.criteriaRated); for (const n of Object.values(s)) expect(n).toBeLessThanOrEqual(a.progress.criteriaRated) }
    }
  })
  it('shows every status at least once', async () => {
    const books = (await Promise.all(['jordan', 'casey'].map(async (userId) => { const r = await createMockApi({ db, userId }).getDashboard(); if (!r.ok) throw new Error('mock failed'); return r.data.books }))).flat()
    expect(sorted([...new Set(db.assignments.map((a) => a.state))])).toEqual(sorted(ASSIGNMENT_STATES))
    expect(sorted([...new Set(books.flatMap((b) => b.tabs))])).toEqual(sorted(TABS))
    expect(sorted([...new Set(books.flatMap((b) => b.attention)), 'unassigned'])).toEqual(sorted(ATTENTION_REASONS))
    expect(sorted([...new Set(books.flatMap((b) => b.rubrics.map((r) => r.status))), 'published', 'review-submitted'])).toEqual(sorted(RUBRIC_STATUSES))
  })
})

// Stands in for the database: the real backend answers every call with NOT_AUTHENTICATED.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc: async () => ({ data: null, error: { code: 'P0001', message: 'NOT_AUTHENTICATED', details: 'Please sign in.' } }) }),
}))

describe('choosing the backend', () => {
  afterEach(() => vi.unstubAllEnvs())
  const code = async () => { const r = await getCoordinatorApi().getDashboard(); return r.ok ? r.data.me.id : r.error.code }
  it('is off unless asked for, so the existing dashboard stays', async () => { vi.stubEnv('COORDINATOR_API', ''); expect(await code()).toBe('NOT_IMPLEMENTED') })
  it('uses the real backend when asked for', async () => { vi.stubEnv('COORDINATOR_API', 'real'); expect(await code()).toBe('NOT_AUTHENTICATED') })
  it('runs when asked for', async () => { vi.stubEnv('COORDINATOR_API', 'mock'); vi.stubEnv('VERCEL_ENV', 'preview'); expect(await code()).toBe('jordan') })
  it('switches user', async () => { vi.stubEnv('COORDINATOR_API', 'mock'); vi.stubEnv('COORDINATOR_MOCK_USER', 'dana'); expect(await code()).toBe('dana') })
  it('never runs in production', async () => { vi.stubEnv('COORDINATOR_API', 'mock'); vi.stubEnv('VERCEL_ENV', 'production'); expect(await code()).toBe('NOT_IMPLEMENTED') })
})

describe('boundary', () => {
  it('no file that uses the coordinator API queries the database directly', () => {
    const files = ['app', 'components', 'features', 'hooks'].flatMap((d) =>
      fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(d, String(f))).filter((f) => /\.tsx?$/.test(f)))
    const bad = files.filter((f) => { const s = read(f); return s.includes('@/lib/coordinator') && /\.from\(\s*['"`]/.test(s) })
    expect(bad).toEqual([])
  })
})
