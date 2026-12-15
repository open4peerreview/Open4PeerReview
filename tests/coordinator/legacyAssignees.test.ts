import { describe, expect, it } from 'vitest'

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { openAssigneesByDoc, type LegacyAssignmentRow } from '@/lib/coordinator/legacyAssignees'

const ana = { id: 'ana', display_name: 'Ana', email: 'ana@example.test' }
const ben = { id: 'ben', display_name: null, email: 'ben@example.test' }

function row(documentId: string, reviewer: LegacyAssignmentRow['reviewer'], ended: Partial<LegacyAssignmentRow> = {}): LegacyAssignmentRow {
  return { document_id: documentId, declined_at: null, removed_at: null, cancelled_at: null, reviewer, ...ended }
}

describe('assigned reviewers on the old coordinator page', () => {
  it('lists a reviewer once when they hold one assignment per rubric', () => {
    const byDoc = openAssigneesByDoc([row('book-1', ana), row('book-1', ana), row('book-1', ben)])
    expect(byDoc.get('book-1')).toEqual([ana, ben])
  })

  it('leaves out declined, removed and cancelled assignments', () => {
    const byDoc = openAssigneesByDoc([
      row('book-1', ana, { declined_at: '2026-12-01T00:00:00Z' }),
      row('book-1', ben, { removed_at: '2026-12-01T00:00:00Z' }),
      row('book-2', ana, { cancelled_at: '2026-12-01T00:00:00Z' }),
    ])
    expect(byDoc.size).toBe(0)
  })

  it('still lists a reviewer whose other rubric has ended', () => {
    const byDoc = openAssigneesByDoc([row('book-1', ana, { declined_at: '2026-12-01T00:00:00Z' }), row('book-1', ana)])
    expect(byDoc.get('book-1')).toEqual([ana])
  })

  it('keeps books apart and skips rows without a reviewer', () => {
    const byDoc = openAssigneesByDoc([row('book-1', ana), row('book-2', ana), row('book-2', null)])
    expect(byDoc.get('book-1')).toEqual([ana])
    expect(byDoc.get('book-2')).toEqual([ana])
  })

  // The generated types predate these columns, so only this catches a query that stops reading them.
  it('is fed by a query that reads when each assignment ended', () => {
    const source = readFileSync(path.resolve(__dirname, '../../lib/supabase/queries.ts'), 'utf8')
    expect(source).toMatch(/document_id, decline_note, declined_at, removed_at, cancelled_at, reviewer:users!reviewer_id/)
  })
})
