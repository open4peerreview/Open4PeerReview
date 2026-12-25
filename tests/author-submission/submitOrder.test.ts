import { beforeEach, describe, expect, it } from 'vitest'
import { submitOpenStaxLink, submitTorusLink, submitWithRubrics } from '@/lib/supabase/queries'

// Every write, in order. A reviewer can start a submitted book at once, so its rubrics must be saved first.
let writes: string[]
let failRubrics: boolean
let draftGone: boolean
let isDraft: boolean
let update: 'ok' | 'refused' | 'reply lost'
let checkFails: boolean

const supabase = {
  auth: { getUser: async () => ({ data: { user: { id: 'author-1' } } }) },
  from: (table: string) => ({
    insert: (row: { is_draft?: boolean }) => {
      writes.push(`insert ${table}${table === 'documents' ? ` draft=${row.is_draft}` : ''}`)
      const error = table === 'document_rubrics' && failRubrics ? new Error('rubrics refused') : null
      return Object.assign(Promise.resolve({ error }), {
        select: () => ({ single: async () => ({ data: { id: 'doc-1', is_draft: row.is_draft }, error: null }) }),
      })
    },
    update: (row: { is_draft?: boolean }) => {
      writes.push(`update ${table} draft=${row.is_draft}`)
      if (update !== 'refused') isDraft = row.is_draft ?? isDraft
      const reply = update === 'ok' ? { data: draftGone ? [] : [{ id: 'doc-1' }], error: null } : { data: null, error: new Error(update) }
      return { eq: () => ({ select: async () => reply }) }
    },
    select: () => ({ eq: async () => ({ data: checkFails ? null : draftGone ? [] : [{ is_draft: isDraft }], error: checkFails ? new Error('500') : null }) }),
    delete: () => ({ eq: async () => { writes.push(`delete ${table}`); return { error: null } } }),
  }),
} as unknown as Parameters<typeof submitWithRubrics>[0]

const book = {
  url: 'https://example.test/book', title: 'T', authors: 'A', subjectMatter: 'math', ccLicense: 'cc_by' as const,
  thirdPartyDisclosure: null, rubricIds: ['r1'], submissionScope: ['public'],
}
const page = { ...book, storagePath: 'x.html', fingerprint: 'x', platform: 'OpenStax' }
const torus = { ...book, courseAccessCode: null }

const inOrder = ['insert documents draft=true', 'delete document_rubrics', 'insert document_rubrics', 'update documents draft=false']

beforeEach(() => { writes = []; failRubrics = false; draftGone = false; isDraft = true; update = 'ok'; checkFails = false })

describe('submitting a new book', () => {
  it('saves the rubrics of a web page before it is submitted', async () => {
    expect((await submitOpenStaxLink(supabase, page)).is_draft).toBe(false)
    expect(writes).toEqual(inOrder)
  })

  it('does the same for a Torus course', async () => {
    expect((await submitTorusLink(supabase, torus)).is_draft).toBe(false)
    expect(writes).toEqual(inOrder)
  })

  it('leaves a draft when the rubrics are refused', async () => {
    failRubrics = true
    await expect(submitTorusLink(supabase, torus)).rejects.toThrow('A copy is saved under Drafts')
    expect(writes).not.toContain('update documents draft=false')
  })

  it.each([false, true])('reports a draft that was deleted meanwhile (rubrics refused: %s)', async refused => {
    draftGone = true
    failRubrics = refused
    await expect(submitTorusLink(supabase, torus)).rejects.toThrow('no longer exists')
  })

  it('leaves a draft when the last step is refused', async () => {
    update = 'refused'
    await expect(submitTorusLink(supabase, torus)).rejects.toThrow('A copy is saved under Drafts')
  })

  // Reporting these as failed would make the author submit a second book.
  it('counts as submitted when only the reply to the last step was lost', async () => {
    update = 'reply lost'
    expect((await submitTorusLink(supabase, torus)).is_draft).toBe(false)
  })

  it('counts as submitted when only the check afterwards fails', async () => {
    checkFails = true
    expect((await submitTorusLink(supabase, torus)).is_draft).toBe(false)
  })

  it('does not claim either when the last reply is lost and the check fails too', async () => {
    update = 'reply lost'
    checkFails = true
    await expect(submitTorusLink(supabase, torus)).rejects.toThrow('could not check whether the book was submitted')
  })

  it('does not claim success when the update changed nothing and the check fails', async () => {
    draftGone = true
    checkFails = true
    await expect(submitWithRubrics(supabase, 'doc-1', [])).rejects.toThrow('could not check')
  })

  it('says so when the author was signed out halfway', async () => {
    draftGone = true
    await expect(submitWithRubrics(Object.assign(Object.create(supabase), { auth: { getUser: async () => ({ data: { user: null } }) } }), 'doc-1', []))
      .rejects.toThrow('You were signed out')
  })

  it('keeps a draft a draft', async () => {
    expect((await submitTorusLink(supabase, { ...torus, isDraft: true })).is_draft).toBe(true)
    expect(writes).toEqual(inOrder.slice(0, 3))
  })
})
