// One snapshot of coordinator data: what the views in views.ts are built from.
// The sample data (mock/fixtures.ts) and the real backend's database read both produce this shape.
import type { AssignmentState, Compensation, CycleEvent, Id, IsoDateTime, IsoDay, License, Page, Progress, ReviewerCandidate } from './types'

export interface ModelUser {
  id: Id; name: string; email: string; institutionId: Id | null; roles: string[]
  reviewerType: ReviewerCandidate['reviewerType']; discipline: string | null; expertise: string[]; specializations: Id[]
}
export interface ModelDoc {
  id: Id; title: string; platform: string; fileType: 'pdf' | 'html' | null; authors: string; subjectMatter: string; disclosure: string | null
  sourceUrl: string | null; license: License; pages: Page[]; rubricIds: Id[]; publicReview: boolean; published: boolean
  authorId: Id; authorEmail: string | null; submittedById: Id; managingId: Id
  submittedAt: IsoDateTime; acceptedAt: IsoDateTime | null; closedAt: IsoDateTime | null
}
export interface ModelAssignment {
  id: Id; docId: Id; rubricId: Id; pages: string[] | null; dueAt: IsoDay | null
  reviewer: { userId: Id | null; name: string; email: string; institutionId: Id | null }
  creditId: Id | null; compensation: Compensation | null; state: AssignmentState
  assignedAt: IsoDateTime; acceptedAt: IsoDateTime | null; startedAt: IsoDateTime | null
  submittedAt: IsoDateTime | null; releasedAt: IsoDateTime | null; endedAt: IsoDateTime | null
  declineNote: string | null; returnCount: number; returnNote: string | null
  /** null until the review row exists. */
  reviewId: Id | null; progress: Progress | null
}
export interface ModelGrant { id: Id; userId: Id; institutionId: Id | null; districtId: Id | null; grantedAt: IsoDateTime; grantedById: Id | null; revokedAt: IsoDateTime | null }
export interface ModelTraining { reviewerId: Id; rubricId: Id | null; completedOn: IsoDay }
export interface ModelAsk { docId: Id; rubricId: Id; pages: string[] | null; dueAt: IsoDay | null; askedAt: IsoDateTime }
export interface ModelData {
  districts: { id: Id; name: string }[]
  institutions: { id: Id; name: string; districtId: Id | null }[]
  rubrics: { id: Id; title: string; criteria: number }[]
  users: ModelUser[]; docs: ModelDoc[]; assignments: ModelAssignment[]; grants: ModelGrant[]
  drafts: { id: Id; ownerId: Id; title: string; platform: string; rubricIds: Id[]; savedAt: IsoDateTime }[]
  training: ModelTraining[]; asks: ModelAsk[]; events: (CycleEvent & { docId: Id })[]
  /** Reviewer search only, from the database: workload at every college as totals, in place of other colleges' assignments. */
  workload?: ModelWorkload[]
}

export interface ModelWorkload { userId: Id; activeCount: number; nextDueAt: IsoDay | null; completed: { rubricId: Id; count: number }[] }
