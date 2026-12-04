// Invented sample data. No real people, colleges or resources.
import type { AssignmentState, Compensation, CycleEvent, Id, IsoDateTime, IsoDay, License, Page, Progress, ReviewerCandidate } from '../types'

export interface MockUser {
  id: Id; name: string; email: string; institutionId: Id | null; roles: string[]
  reviewerType: ReviewerCandidate['reviewerType']; discipline: string | null; expertise: string[]; specializations: Id[]
}
export interface MockDoc {
  id: Id; title: string; platform: string; fileType: 'pdf' | 'html'; authors: string; subjectMatter: string; disclosure: string | null
  sourceUrl: string | null; license: License; pages: Page[]; rubricIds: Id[]; publicReview: boolean; published: boolean
  authorId: Id; authorEmail: string | null; submittedById: Id; managingId: Id
  submittedAt: IsoDateTime; acceptedAt: IsoDateTime | null; closedAt: IsoDateTime | null
}
export interface MockAssignment {
  id: Id; docId: Id; rubricId: Id; pages: string[] | null; dueAt: IsoDay | null
  reviewer: { userId: Id | null; name: string; email: string; institutionId: Id | null }
  creditId: Id | null; compensation: Compensation | null; state: AssignmentState
  assignedAt: IsoDateTime; acceptedAt: IsoDateTime | null; startedAt: IsoDateTime | null
  submittedAt: IsoDateTime | null; releasedAt: IsoDateTime | null; endedAt: IsoDateTime | null
  declineNote: string | null; returnCount: number; returnNote: string | null; reviewId: Id; progress: Progress | null
}
export interface MockGrant { id: Id; userId: Id; institutionId: Id | null; districtId: Id | null; grantedAt: IsoDateTime; grantedById: Id | null; revokedAt: IsoDateTime | null }
export interface MockTraining { reviewerId: Id; rubricId: Id | null; completedOn: IsoDay }
export interface MockAsk { docId: Id; rubricId: Id; pages: string[] | null; dueAt: IsoDay | null; askedAt: IsoDateTime }
export interface MockDb {
  districts: { id: Id; name: string }[]
  institutions: { id: Id; name: string; districtId: Id | null }[]
  rubrics: { id: Id; title: string; criteria: number }[]
  users: MockUser[]; docs: MockDoc[]; assignments: MockAssignment[]; grants: MockGrant[]
  drafts: { id: Id; ownerId: Id; title: string; platform: string; rubricIds: Id[]; savedAt: IsoDateTime }[]
  training: MockTraining[]; asks: MockAsk[]; events: (CycleEvent & { docId: Id })[]
}

export const MOCK_NOW = '2026-12-01T15:00:00.000Z'
const day = (n: number): IsoDateTime => new Date(Date.parse(MOCK_NOW) + n * 86_400_000).toISOString()
const date = (n: number): IsoDay => day(n).slice(0, 10)

const user = (id: Id, name: string, institutionId: Id | null, roles: string[], more: Partial<MockUser> = {}): MockUser => ({
  id, name, email: `${id}@example.test`, institutionId, roles,
  reviewerType: roles.includes('reviewer') ? 'academic_peer' : null, discipline: null, expertise: [], specializations: [], ...more,
})
const progress = (rated: number, total: number, spread: [number, number, number], last: number): Progress => ({
  criteriaRated: rated, criteriaTotal: total, commentCount: rated, annotationCount: Math.floor(rated / 2),
  ratingSpread: { doesNotMeet: spread[0], exemplifies: spread[1], exceeds: spread[2] }, lastActivityAt: day(last),
})

export function createFixtures(): MockDb {
  const users = [
    user('dana', 'Dana Reed', 'office', ['coordinator']),
    user('jordan', 'Jordan Lee', 'college-a', ['coordinator']),
    user('casey', 'Casey Wu', 'college-b', ['coordinator']),
    user('riley', 'Riley Fox', 'college-x', ['coordinator']),
    user('patel', 'Dr. Patel', 'college-a', ['author', 'reviewer'], { discipline: 'biology' }),
    user('ana', 'Ana Ruiz', 'college-a', ['reviewer'], { discipline: 'biology', expertise: ['biology'], specializations: ['r-access'] }),
    user('ben', 'Ben Okoro', 'college-a', ['reviewer'], { discipline: 'history' }),
    user('sam', 'Sam Diaz', 'college-b', ['reviewer'], { discipline: 'biology', expertise: ['biology', 'Ecology'] }),
    user('kim', 'Kim Novak', 'college-b', ['reviewer'], { reviewerType: 'industry_expert' }),
    user('lee', 'Lee Grant', null, ['reviewer']),
    user('nora', 'Nora Bell', 'college-a', ['reviewer']),
  ]
  const chapters: Page[] = [1, 2, 3].map((n) => ({ url: `https://example.test/bio/${n}`, title: null }))
  const doc = (id: Id, title: string, managingId: Id, rubricIds: Id[], more: Partial<MockDoc> = {}): MockDoc => ({
    id, title, platform: 'OpenStax', fileType: 'html', authors: 'Dr. Patel', subjectMatter: 'biology', disclosure: null,
    sourceUrl: `https://example.test/${id}`, license: 'cc_by', pages: [], rubricIds, publicReview: false, published: false,
    authorId: 'patel', authorEmail: null, submittedById: 'patel', managingId,
    submittedAt: day(-40), acceptedAt: day(-39), closedAt: null, ...more,
  })
  const assign = (id: Id, docId: Id, rubricId: Id, userId: Id, state: AssignmentState, more: Partial<MockAssignment> = {}): MockAssignment => {
    const u = users.find((x) => x.id === userId)!
    const accepted = !['awaiting_acceptance', 'declined'].includes(state)
    const started = accepted && state !== 'not_started'
    const submitted = state === 'submitted' || state === 'released'
    return {
      id, docId, rubricId, pages: null, dueAt: date(10),
      reviewer: { userId, name: u.name, email: u.email, institutionId: u.institutionId },
      creditId: u.institutionId, compensation: null, state,
      assignedAt: day(-12), acceptedAt: accepted ? day(-11) : null, startedAt: started ? day(-10) : null,
      submittedAt: submitted ? day(-3) : null, releasedAt: state === 'released' ? day(-2) : null,
      endedAt: ['declined', 'removed', 'cancelled'].includes(state) ? day(-4) : null,
      declineNote: null, returnCount: 0, returnNote: null, reviewId: `review-${id}`,
      progress: accepted ? (started ? progress(4, 8, [1, 2, 1], -1) : progress(0, 8, [0, 0, 0], -1)) : null, ...more,
    }
  }
  const grant = (id: Id, userId: Id, institutionId: Id | null, districtId: Id | null = null): MockGrant =>
    ({ id, userId, institutionId, districtId, grantedAt: day(-60), grantedById: null, revokedAt: null })
  const paidByHome: Compensation = { paidBy: 'home_institution', homeApproval: { confirmedAt: day(-12), confirmedByName: 'Jordan Lee' } }
  const unpaid: Compensation = { paidBy: 'unpaid', homeApproval: null }

  return {
    districts: [{ id: 'district-1', name: 'Example District' }, { id: 'district-2', name: 'Other District' }],
    institutions: [
      { id: 'college-a', name: 'College A', districtId: 'district-1' },
      { id: 'college-b', name: 'College B', districtId: 'district-1' },
      { id: 'college-x', name: 'College X', districtId: 'district-2' },
      { id: 'office', name: 'District Office', districtId: null },
    ],
    rubrics: [
      { id: 'r-access', title: 'Accessibility', criteria: 8 },
      { id: 'r-copy', title: 'Copyright Review', criteria: 8 },
      { id: 'r-disc', title: 'Disciplinary Appropriateness', criteria: 7 },
    ],
    users,
    grants: [
      grant('g-dana', 'dana', null, 'district-1'), grant('g-jordan', 'jordan', 'college-a'),
      grant('g-casey', 'casey', 'college-b'), grant('g-riley', 'riley', 'college-x'),
    ],
    docs: [
      doc('doc-new', 'Intro to Statistics', 'college-a', ['r-access', 'r-copy'], { acceptedAt: null, submittedAt: day(-1), platform: 'PDF', fileType: 'pdf', sourceUrl: null, subjectMatter: 'mathematics' }),
      doc('doc-active', 'Open Biology', 'college-a', ['r-access', 'r-copy', 'r-disc'], { pages: chapters, sourceUrl: chapters[0].url }),
      // Submitted by a coordinator for an author who has no account yet.
      doc('doc-invited', 'World History Reader', 'college-a', ['r-access', 'r-copy'], { platform: 'Pressbooks', submittedById: 'jordan', authorId: 'jordan', authorEmail: 'alex.moore@example.test', authors: 'Alex Moore', subjectMatter: 'history' }),
      doc('doc-ready', 'Writing Basics', 'college-a', ['r-access'], { publicReview: true, subjectMatter: 'arts_and_humanities' }),
      doc('doc-closed', 'Art Appreciation', 'college-a', ['r-access', 'r-copy'], { closedAt: day(-5), subjectMatter: 'arts_and_humanities' }),
      doc('doc-other', 'College B Chemistry', 'college-b', ['r-access'], { platform: 'OLI Torus', authorId: 'kim', submittedById: 'kim', authors: 'Kim Novak', subjectMatter: 'chemistry' }),
      doc('doc-x', 'College X Physics', 'college-x', ['r-access'], { authorId: 'lee', submittedById: 'lee', authors: 'Lee Grant', subjectMatter: 'physics' }),
    ],
    assignments: [
      // One rubric, two reviewers: one submitted, one still working. Sam is from another college.
      assign('as-submitted', 'doc-active', 'r-access', 'ana', 'submitted', { progress: progress(8, 8, [1, 6, 4], -3) }),
      assign('as-cross', 'doc-active', 'r-access', 'sam', 'in_progress', { compensation: paidByHome }),
      // Overdue and inactive. Every rating is at one level, which shows in the spread only.
      assign('as-overdue', 'doc-active', 'r-copy', 'ben', 'in_progress', { dueAt: date(-2), progress: progress(3, 8, [0, 3, 0], -9) }),
      // Declined, then someone else. Page 3 is covered by nobody.
      assign('as-declined', 'doc-active', 'r-disc', 'kim', 'declined', { declineNote: 'On leave this month.', compensation: unpaid, pages: [chapters[0].url] }),
      assign('as-notstarted', 'doc-active', 'r-disc', 'ana', 'not_started', { acceptedAt: day(-1), pages: [chapters[0].url, chapters[1].url] }),
      assign('as-returned', 'doc-invited', 'r-access', 'ben', 'returned', { returnCount: 1, returnNote: 'Criterion 3 has no comment.', progress: progress(8, 8, [2, 4, 2], -1) }),
      assign('as-removed', 'doc-invited', 'r-access', 'sam', 'removed', { compensation: unpaid }),
      assign('as-waiting', 'doc-invited', 'r-copy', 'ana', 'awaiting_acceptance', { assignedAt: day(-1) }),
      // Invited by email, no account yet.
      { ...assign('as-invited', 'doc-invited', 'r-copy', 'lee', 'awaiting_acceptance', { assignedAt: day(-1), compensation: unpaid }),
        reviewer: { userId: null, name: 'Morgan Yu', email: 'morgan.yu@example.test', institutionId: null }, creditId: null },
      assign('as-ready', 'doc-ready', 'r-access', 'ana', 'released', { progress: progress(8, 8, [0, 6, 2], -3) }),
      assign('as-closed', 'doc-closed', 'r-access', 'sam', 'released', { compensation: paidByHome, progress: progress(8, 8, [1, 6, 1], -8) }),
      assign('as-cancelled', 'doc-closed', 'r-copy', 'ben', 'cancelled'),
      // College A's reviewer working for College B.
      assign('as-other', 'doc-other', 'r-access', 'ana', 'in_progress', { compensation: paidByHome, dueAt: date(5) }),
    ],
    drafts: [{ id: 'draft-1', ownerId: 'jordan', title: 'College Algebra', platform: 'OpenStax', rubricIds: ['r-access'], savedAt: day(-2) }],
    training: [
      { reviewerId: 'ana', rubricId: null, completedOn: '2026-09-15' },
      { reviewerId: 'ana', rubricId: 'r-access', completedOn: '2026-09-20' },
      { reviewerId: 'sam', rubricId: null, completedOn: '2026-10-01' },
    ],
    asks: [{ docId: 'doc-invited', rubricId: 'r-copy', pages: null, dueAt: date(14), askedAt: day(-2) }],
    events: [{ id: 'ev-seed', docId: 'doc-active', at: day(-39), actorName: 'Jordan Lee', type: 'submission_accepted', rubric: null, reviewerName: null, change: null }],
  }
}
