// The rules that differ when SubmissionModal submits for someone else (ST-1).
// Kept apart from the form so they can be tested.

export type SubmissionScope = 'organization' | 'public'

/** What is wrong with the author's email, or null. The contract still has the last word. */
export function authorEmailProblem(email: string): string | null {
  const value = email.trim()
  if (!value) return 'Author email is required.'
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : 'Enter a valid email.'
}
