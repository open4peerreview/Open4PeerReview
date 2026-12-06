import { getCoordinatorApi } from '@/lib/coordinator'
import type { MyAssignment, Result } from '@/lib/coordinator/types'

export type { MyAssignment }

// Part 7 (#41, ST-7): the reviewer's own work from the coordinator API
// contract, read on the server. Kept in its own file: ReviewerDashboard.tsx
// still queries the database for book details and progress, and a file that
// imports the contract must not do that (tests/coordinator, boundary).

/**
 * Current assignments of the signed-in reviewer: rubric, pages, due date, state,
 * return note and whether the console may still save. Declined, removed and
 * cancelled work is not in the list. Returns null while the contract is not
 * connected (NOT_IMPLEMENTED), so the dashboard keeps its own queries.
 */
export async function loadMyAssignments(): Promise<Result<MyAssignment[]> | null> {
  const result = await getCoordinatorApi().listMyAssignments()
  if (!result.ok && result.error.code === 'NOT_IMPLEMENTED') return null
  return result
}
