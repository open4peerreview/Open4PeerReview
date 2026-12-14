import type {
  AssignInput, Book, ContactLog, CycleEvent, Dashboard, DistrictOverview, GrantInput, HomeReviewerWork, Id, InstitutionReviewer,
  IsoDay, MyAssignment, RegisterInput, Result, ReviewerCandidate, ReviewerQuery, SubmissionChanges, TrainingInput,
} from './types'

type R<T> = Promise<Result<T>>

/** The whole interface between frontend and backend. Mock and real backend both implement it. */
export interface CoordinatorApi {
  // Coordinator and district: read
  getDashboard(institutionId?: Id): R<Dashboard>
  getHistory(documentId: Id): R<CycleEvent[]>
  searchReviewers(query: ReviewerQuery): R<ReviewerCandidate[]>
  listHomeReviewerWork(institutionId?: Id): R<HomeReviewerWork[]>

  // Coordinator and district: write
  registerSubmission(documentId: Id, input: RegisterInput): R<Book>
  updateSubmission(documentId: Id, changes: SubmissionChanges): R<Book>
  acceptSubmission(documentId: Id): R<Book>
  assignReviewer(input: AssignInput): R<Book>
  setDueDate(assignmentId: Id, dueAt: IsoDay | null): R<Book>
  removeReviewer(assignmentId: Id): R<Book>
  reassign(assignmentId: Id, input: Pick<AssignInput, 'reviewer' | 'compensation'>): R<Book>
  approveReview(reviewId: Id): R<Book>
  returnReview(reviewId: Id, note: string): R<Book>
  closeCycle(documentId: Id, options?: { cancelOpenWork: boolean }): R<Book>
  recordTraining(input: TrainingInput): R<InstitutionReviewer>
  logContact(input: ContactLog): R<null>

  // District only
  getDistrictOverview(): R<DistrictOverview>
  grantAccess(input: GrantInput): R<DistrictOverview>
  revokeAccess(grantId: Id): R<DistrictOverview>

  // Reviewer
  listMyAssignments(): R<MyAssignment[]>
  acceptDocument(documentId: Id): R<MyAssignment[]>
  declineDocument(documentId: Id, note: string): R<null>
}
