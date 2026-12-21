/**
 * The rubrics a reviewer works on: the ones of their open assignments. The console
 * counts every rubric it shows towards a finished review, so one they were not
 * given would keep the review open for good.
 *
 * All of them for a whole-book assignment (rubric_id null), for a public book,
 * which has no assignments, and for work that has ended, which stays readable.
 */
export function assignedRubrics<T extends { id: string }>(
  rubrics: T[],
  openAssignments: { rubric_id: string | null }[],
): T[] {
  if (openAssignments.some(a => a.rubric_id === null)) return rubrics
  const ids = new Set(openAssignments.map(a => a.rubric_id))
  const assigned = rubrics.filter(r => ids.has(r.id))
  return assigned.length > 0 ? assigned : rubrics
}
