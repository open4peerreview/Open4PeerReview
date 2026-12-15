// The old coordinator page lists who is assigned to each book.

type Reviewer = { id: string; display_name: string | null; email: string }

export type LegacyAssignmentRow = {
  document_id: string
  declined_at: string | null
  removed_at: string | null
  cancelled_at: string | null
  reviewer: Reviewer | null
}

/**
 * Each reviewer with open work on a book, once. A reviewer holds one assignment
 * per rubric, so the same person can appear on several rows. Declined, removed
 * and cancelled rows have ended and are left out.
 */
export function openAssigneesByDoc(rows: LegacyAssignmentRow[]): Map<string, Reviewer[]> {
  const byDoc = new Map<string, Reviewer[]>()
  for (const row of rows) {
    const reviewer = row.reviewer
    if (!reviewer || row.declined_at || row.removed_at || row.cancelled_at) continue
    const list = byDoc.get(row.document_id) ?? []
    if (list.some(r => r.id === reviewer.id)) continue
    list.push({ id: reviewer.id, display_name: reviewer.display_name, email: reviewer.email })
    byDoc.set(row.document_id, list)
  }
  return byDoc
}
