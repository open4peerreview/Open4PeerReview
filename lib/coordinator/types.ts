// Coordinator Dashboard R1: the shapes shared by frontend and backend.
// Explained in docs/coordinator/api-contract.md. Change both together;
// tests/coordinator/contract-doc.test.ts fails when they disagree.

export type Id = string
/** ISO 8601 timestamp in UTC. */
export type IsoDateTime = string
/** Calendar day, YYYY-MM-DD. */
export type IsoDay = string

export const ERROR_CODES = [
  'NOT_AUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'VALIDATION', 'NOT_IMPLEMENTED',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export interface ApiError {
  code: ErrorCode
  /** Safe to show to the user. */
  message: string
  /** The input that is wrong: VALIDATION, and NOT_FOUND for grantAccess's email. */
  field?: string
  /** closeCycle only: what would be cancelled. */
  openWork?: { assignments: number; submittedReviews: number }
}

/** The action worked, but something beside it did not. */
export interface Notice { code: 'EMAIL_NOT_SENT'; message: string }

export type Result<T> =
  | { ok: true; data: T; notices: Notice[] }
  | { ok: false; error: ApiError }

// ── Statuses ─────────────────────────────────────────────────

/** One reviewer on one rubric of one book. */
export const ASSIGNMENT_STATES = [
  'awaiting_acceptance', 'not_started', 'in_progress', 'returned', 'submitted', 'released',
  'declined', 'removed', 'cancelled',
] as const
export type AssignmentState = (typeof ASSIGNMENT_STATES)[number]

/** One rubric of one book. The words the existing StatusBadge uses. */
export const RUBRIC_STATUSES = [
  'unassigned', 'assigned', 'under-review', 'review-submitted', 'feedback-ready', 'published',
] as const
export type RubricStatus = (typeof RUBRIC_STATUSES)[number]

/** The existing dashboard tabs, plus closed. A book is in every tab where it belongs. */
export const TABS = ['need-assignment', 'under-review', 'need-approval', 'approved', 'closed'] as const
export type Tab = (typeof TABS)[number]

/** Why something needs the coordinator now. */
export const ATTENTION_REASONS = ['to_accept', 'unassigned', 'overdue', 'inactive', 'to_screen'] as const
export type AttentionReason = (typeof ATTENTION_REASONS)[number]

// ── People and resources ─────────────────────────────────────

export interface Institution { id: Id; name: string }
export interface Rubric { id: Id; title: string }
/** title is null until chapter titles exist. Then show the url. */
export interface Page { url: string; title: string | null }

export interface Person {
  id: Id
  name: string
  email: string
  institution: Institution | null
}

/** Someone who may not have an account yet. */
export interface Contact {
  /** null until they sign up with this email. */
  userId: Id | null
  name: string
  email: string
  institution: Institution | null
}

/** null = not recorded. Display only; never blocks an assignment. */
export interface TrainingStatus { hubCompletedOn: IsoDay | null; rubricCompletedOn: IsoDay | null }

/** One of this college's reviewers, with every training on record. */
export interface InstitutionReviewer {
  person: Person
  hubCompletedOn: IsoDay | null
  /** Every rubric, in title order. null = not recorded. */
  rubrics: { rubric: Rubric; completedOn: IsoDay | null }[]
}

export const PAYERS = ['home_institution', 'managing_institution', 'unpaid'] as const
export type Payer = (typeof PAYERS)[number]

export interface Compensation {
  paidBy: Payer
  /** Required when paidBy is home_institution. The approval itself happens outside the platform. */
  homeApproval: { confirmedAt: IsoDateTime; confirmedByName: string } | null
}

// ── Dashboard ────────────────────────────────────────────────

export interface Dashboard {
  me: Person
  /** district: can switch between every college in the district. */
  access: 'coordinator' | 'district'
  /** The college shown. */
  institution: Institution
  /** Colleges this person can switch to, in name order. Show the switcher when there is more than one. */
  switchableInstitutions: Institution[]
  books: Book[]
  /** The caller's own unfinished submissions. Fits the existing DraftCard. */
  drafts: Draft[]
  /** Members page: this college's reviewers. */
  reviewers: InstitutionReviewer[]
  /** Choices for forms. */
  rubrics: Rubric[]
  allInstitutions: Institution[]
}

export interface Draft { id: Id; title: string; platform: string; rubrics: Rubric[]; savedAt: IsoDateTime }

/** One submission. Fits the existing CoordinatorReviewCard as it is. */
export interface Book {
  id: Id
  title: string
  platform: string
  authors: string
  discipline: string
  ccLicense: string
  submittedAt: IsoDateTime
  publicReview: boolean
  rubrics: BookRubric[]

  fileType: 'pdf' | 'html' | null
  /** Receives the report. userId is null until they join. */
  author: Contact
  /** null = the author submitted it. */
  submittedBy: Person | null
  /** Every page, main link first. Empty when pages cannot be chosen (PDF, OLI Torus, single page). */
  pages: Page[]
  acceptedAt: IsoDateTime | null
  closedAt: IsoDateTime | null
  tabs: Tab[]
  attention: AttentionReason[]
}

export interface BookRubric {
  rubricId: Id
  rubricTitle: string
  /** The least advanced current reviewer. */
  status: RubricStatus
  /** Reviewers working on it now. Several are allowed. */
  assignments: Assignment[]
  /** Declined, removed or cancelled. Newest first. */
  pastAssignments: Assignment[]
  /** Pages no current reviewer covers. A warning, never a block. Empty while nobody is assigned. */
  uncoveredPages: Page[]
  /** What was last asked by email. Prefills Assign. */
  lastAsk: { pages: string[] | null; dueAt: IsoDay | null; askedAt: IsoDateTime } | null
}

export interface Assignment {
  assignmentId: Id
  reviewer: Contact
  /** The reviewer's college when assigned. Never changes afterwards. */
  creditInstitution: Institution | null
  /** null when the reviewer belongs to the managing college. */
  compensation: Compensation | null
  training: TrainingStatus
  state: AssignmentState
  /** null = the whole book. */
  pages: Page[] | null
  dueAt: IsoDay | null
  attention: AttentionReason[]
  timeline: {
    assignedAt: IsoDateTime
    acceptedAt: IsoDateTime | null
    startedAt: IsoDateTime | null
    submittedAt: IsoDateTime | null
    releasedAt: IsoDateTime | null
    endedAt: IsoDateTime | null
  }
  declineNote: string | null
  returnCount: number
  /** Only while returned. */
  returnNote: string | null
  /** null until accepted. Numbers only, also after the draft is locked. */
  progress: Progress | null
  /** Opens the report. null while the review is a draft. */
  reviewId: Id | null
}

/** Numbers only. Draft text is never part of this contract. */
export interface Progress {
  criteriaRated: number
  criteriaTotal: number
  commentCount: number
  annotationCount: number
  /** One criterion can have several levels, so the sum can exceed criteriaRated. */
  ratingSpread: { doesNotMeet: number; exemplifies: number; exceeds: number }
  lastActivityAt: IsoDateTime | null
}

export interface ReviewerCandidate {
  person: Person
  reviewerType: 'academic_peer' | 'industry_expert' | null
  /** Display text, not the stored key. */
  primaryDiscipline: string | null
  expertiseTags: string[]
  rubricSpecializations: Rubric[]
  completedByRubric: { rubric: Rubric; count: number }[]
  /** Includes returned work. Never says which work, or whether any was returned. */
  activeCount: number
  nextDueAt: IsoDay | null
  training: TrainingStatus
  isOwnInstitution: boolean
  /** Already has, or had, a review for this rubric of this book. Cannot be assigned. */
  alreadyOnRubric: boolean
}

/** Work this college's reviewers do for another college. */
export interface HomeReviewerWork {
  assignmentId: Id
  reviewer: Contact
  forInstitution: Institution
  resourceTitle: string
  rubric: Rubric
  assignedAt: IsoDateTime
  /** When the managing coordinator released the review. null = not completed. */
  completedAt: IsoDateTime | null
  compensation: Compensation | null
  training: TrainingStatus
}

export const EVENT_TYPES = [
  'submission_received', 'author_set', 'submission_edited', 'submission_accepted',
  'availability_asked', 'reviewer_assigned', 'assignment_accepted', 'assignment_declined',
  'reviewer_removed', 'reviewer_reassigned', 'due_date_changed', 'check_in_sent', 'reminder_sent',
  'author_reminded', 'review_submitted', 'review_released', 'review_returned', 'assignment_cancelled', 'cycle_closed',
] as const
export type EventType = (typeof EVENT_TYPES)[number]

/** Never holds review content. */
export interface CycleEvent {
  id: Id
  at: IsoDateTime
  actorName: string
  type: EventType
  rubric: Rubric | null
  /** The reviewer it is about. */
  reviewerName: string | null
  change: { field: string; from: string | null; to: string | null } | null
}

// ── District ─────────────────────────────────────────────────

export interface DistrictOverview {
  district: { id: Id; name: string }
  /** In name order. */
  colleges: DistrictCollege[]
  /** District accounts. */
  admins: AccessGrant[]
}

export interface DistrictCollege {
  institution: Institution
  /** Books in each tab. */
  bookCounts: Record<Tab, number>
  overdueCount: number
  coordinators: AccessGrant[]
}

export interface AccessGrant {
  grantId: Id
  person: Person
  grantedAt: IsoDateTime
  /** null = set up by the project team. */
  grantedByName: string | null
}

// ── Reviewer ─────────────────────────────────────────────────

/** Adds the rubric, pages and due date to the existing reviewer cards and console. */
export interface MyAssignment {
  assignmentId: Id
  documentId: Id
  rubric: Rubric
  /** null = the whole book. */
  pages: Page[] | null
  dueAt: IsoDay | null
  state: AssignmentState
  managingInstitution: Institution
  returnNote: string | null
  reviewId: Id | null
  /** False before acceptance and after submission, removal, cancellation or close. */
  canEdit: boolean
}

// ── Inputs ───────────────────────────────────────────────────

export interface RegisterInput {
  /** Where the report goes. */
  authorEmail: string
  /** The college shown on the dashboard. */
  institutionId: Id
}

export interface SubmissionChanges {
  title?: string
  authors?: string
  subjectMatter?: string
  license?: License
  thirdPartyDisclosure?: string | null
  /** Before acceptance only. Not for PDFs. */
  sourceUrl?: string
  /** After acceptance, rubrics can be added but not removed. */
  rubricIds?: Id[]
}
export const LICENSES = ['cc_by', 'cc_by_sa', 'cc_by_nd', 'cc_by_nc', 'cc_by_nc_sa', 'cc_by_nc_nd'] as const
export type License = (typeof LICENSES)[number]

export interface AssignInput {
  documentId: Id
  rubricId: Id
  /** Page urls from Book.pages. null = the whole book. */
  pages: string[] | null
  dueAt: IsoDay | null
  /** An existing user, or an email for someone without an account. */
  reviewer: { userId: Id } | { name: string; email: string; institutionId: Id | null }
  /** Required unless the reviewer belongs to the managing college. */
  compensation?: { paidBy: Payer; homeApprovalConfirmed: boolean }
}

export interface ReviewerQuery {
  documentId: Id
  rubricId: Id
  text?: string
  discipline?: string
  specializationId?: Id
  institutionId?: Id
}

export type ContactLog =
  | { kind: 'availability_asked'; documentId: Id; rubricId: Id; pages: string[] | null; dueAt: IsoDay | null }
  | { kind: 'check_in_sent' | 'reminder_sent'; assignmentId: Id }
  | { kind: 'author_reminded'; documentId: Id }

export interface TrainingInput {
  reviewerId: Id
  training: { kind: 'hub' } | { kind: 'rubric'; rubricId: Id }
  /** null clears a wrong entry. */
  completedOn: IsoDay | null
}

export interface GrantInput {
  /** Must already have an account. */
  email: string
  /** A college in the district, or null for a district account. */
  institutionId: Id | null
}
