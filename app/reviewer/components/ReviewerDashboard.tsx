import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAllDocumentsWithRubrics } from '@/lib/supabase/queries'
import { EXPERT_DOMAIN_LABELS, CC_LICENSE_LABELS } from '@/types'
import type { ExpertDomain, CreativeCommonsLicense } from '@/types'
import { ReviewerDashboardClient } from './ReviewerDashboardClient'
import { loadMyAssignments, type MyAssignment } from './myAssignments'

// Part 7 (#41, ST-7): the reviewer's cards show exactly what the coordinator
// assigned. Which rubrics, pages, due dates, states and return notes come from
// the contract (loadMyAssignments, in its own file). Book details and the
// reviewer's own progress still come from the review service, because the
// contract carries neither (inventory gap 8). While the contract is not
// connected, the dashboard works exactly as before.

interface Props {
  userId: string
  displayName: string
}

type Supabase = Awaited<ReturnType<typeof createClient>>
type Doc = Awaited<ReturnType<typeof getAllDocumentsWithRubrics>>[number]
type ReviewScoreRow = { id: string; rubric_item_id: string; criterion_scores: string[] }
type ReviewRow = { id: string; status: string; reviewer_id: string; submitted_at: string | null; rubric_id: string | null; notes: string | null; review_scores: ReviewScoreRow[]; review_rubric_submissions?: { rubric_id: string }[] }
type AuthorRow = { display_name: string | null; email: string } | null
type RubricRow = { id: string; title: string; rubric_items?: { id: string }[] }

function getFileLabel(fileType: string | null): string {
  if (fileType === 'pdf') return 'PDF'
  if (fileType === 'html') return 'Web URL'
  return fileType?.toUpperCase() ?? ''
}

function mapRubrics(doc: Doc) {
  return (doc.document_rubrics ?? [])
    .map(dr => dr.rubric as RubricRow | null)
    .filter((r): r is RubricRow => r !== null)
}

function disciplineOf(doc: Doc) {
  return EXPERT_DOMAIN_LABELS[doc.subject_matter as ExpertDomain] ?? doc.subject_matter ?? ''
}

function licenseOf(doc: Doc) {
  return CC_LICENSE_LABELS[doc.creative_commons_license as CreativeCommonsLicense] ?? doc.creative_commons_license ?? ''
}

function authorOf(doc: Doc) {
  const author = doc.author as AuthorRow
  return author?.display_name ?? author?.email ?? 'Unknown'
}

// ── On the contract ──────────────────────────────────────────────────────────

const ACTIVE_STATES = ['not_started', 'in_progress', 'returned']

/** The reviewer's rows for one rubric of one book, from the review service, when it has them. */
function progressFor(doc: Doc | undefined, userId: string, rubricId: string) {
  const rubric = doc ? mapRubrics(doc).find(r => r.id === rubricId) : undefined
  const reviews = (doc?.reviews ?? []) as ReviewRow[]
  const myReview = reviews.find(rev => rev.reviewer_id === userId && rev.rubric_id === rubricId) ?? null
  const itemIds = new Set((rubric?.rubric_items ?? []).map(i => i.id))
  const ratedCount = (myReview?.review_scores ?? []).filter(rs => itemIds.has(rs.rubric_item_id) && (rs.criterion_scores ?? []).length > 0).length
  return { ratedCount, totalCount: itemIds.size, submittedAt: myReview?.submitted_at ?? null, notes: myReview?.notes ?? null }
}

function cardsFromContract(assignments: MyAssignment[], documents: Doc[], userId: string) {
  const byBook = new Map<string, MyAssignment[]>()
  for (const a of assignments) byBook.set(a.documentId, [...(byBook.get(a.documentId) ?? []), a])

  const activeCards: Parameters<typeof ReviewerDashboardClient>[0]['activeCards'] = []
  const completedCards: Parameters<typeof ReviewerDashboardClient>[0]['completedCards'] = []
  const taskCards: Parameters<typeof ReviewerDashboardClient>[0]['taskCards'] = []

  for (const [documentId, list] of byBook) {
    const doc = documents.find(d => d.id === documentId)
    const title = doc?.title ?? `Book ${documentId}`
    const platform = doc ? (doc.platform ?? getFileLabel(doc.file_type)) : list[0].managingInstitution.name
    const base = {
      id: documentId,
      title,
      platform,
      authorName: doc ? authorOf(doc) : 'Author not loaded',
      discipline: doc ? disciplineOf(doc) : '',
      ccLicense: doc ? licenseOf(doc) : '',
      description: doc?.third_party_content_disclosure ?? '',
      publicReview: doc?.public_review ?? false,
    }

    // ST-6/ST-7: every waiting rubric of a book is accepted or declined together.
    const waiting = list.filter(a => a.state === 'awaiting_acceptance')
    if (waiting.length > 0) {
      taskCards.push({
        ...base,
        submittedAt: doc?.created_at ?? '',
        managingInstitution: waiting[0].managingInstitution.name,
        rubrics: waiting.map(a => ({ rubricId: a.rubric.id, rubricTitle: a.rubric.title, pages: a.pages, dueAt: a.dueAt })),
      })
    }

    const mine = list.filter(a => a.state !== 'awaiting_acceptance')
    if (mine.length === 0) continue
    const rubrics = mine.map(a => {
      const p = progressFor(doc, userId, a.rubric.id)
      return {
        rubricId: a.rubric.id,
        rubricTitle: a.rubric.title,
        ratedCount: p.ratedCount,
        totalCount: p.totalCount,
        reviewId: a.reviewId,
        status: a.state,
        started: a.state === 'in_progress' || a.state === 'returned',
        pages: a.pages,
        dueAt: a.dueAt,
        returnNote: a.returnNote,
        canEdit: a.canEdit,
      }
    })

    if (mine.some(a => ACTIVE_STATES.includes(a.state))) {
      const defaultRubric = mine.find(a => a.state === 'returned' || a.state === 'in_progress') ?? mine.find(a => a.canEdit) ?? mine[0]
      activeCards.push({
        ...base,
        claimedAt: doc?.created_at ?? '',
        rubrics,
        hasGeneralComment: mine.some(a => !!progressFor(doc, userId, a.rubric.id).notes?.trim()),
        sourceUrl: doc?.source_url ?? null,
        courseAccessCode: doc?.course_access_code ?? null,
        defaultRubricId: defaultRubric.rubric.id,
      })
    } else {
      // Everything of mine on this book is submitted or released (also after the cycle closed).
      const dates = mine.map(a => progressFor(doc, userId, a.rubric.id).submittedAt).filter((d): d is string => !!d).sort()
      completedCards.push({
        ...base,
        rubrics: rubrics.map(r => ({ rubricId: r.rubricId, rubricTitle: r.rubricTitle })),
        completedAt: dates.at(-1) ?? '',
        reviewUrl: `/author/feedback/${documentId}?from=reviewer&view=report`,
      })
    }
  }

  const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title)
  return { activeCards: activeCards.sort(byTitle), completedCards: completedCards.sort(byTitle), taskCards: taskCards.sort(byTitle) }
}

// ── Before the contract (unchanged) ──────────────────────────────────────────

async function legacyCards(supabase: Supabase, userId: string) {
  const documents = await getAllDocumentsWithRubrics(supabase)

  // Fetch coordinator assignments for this reviewer (open ones only)
  const { data: assignmentsData } = await supabase
    .from('document_assignments')
    .select('document_id')
    .eq('reviewer_id', userId)
    .is('declined_at', null)
    .is('removed_at', null)
    .is('cancelled_at', null)
  const assignedIds = new Set((assignmentsData ?? []).map(a => a.document_id))

  // Each rubric assigned to a document has its own independent review row
  // (document_id, rubric_id, reviewer_id) — never collapse them into "the" review.
  function mapRubricsWithProgress(doc: Doc) {
    const reviews = (doc.reviews ?? []) as ReviewRow[]
    const myReviews = reviews.filter(rev => rev.reviewer_id === userId)
    return mapRubrics(doc).map(r => {
      const myReview = myReviews.find(rev => rev.rubric_id === r.id) ?? null
      const myScores = myReview?.review_scores ?? []
      const rubricItemIds = new Set((r.rubric_items ?? []).map(item => item.id))
      const totalCount = rubricItemIds.size
      const ratedCount = myScores.filter(
        rs => rubricItemIds.has(rs.rubric_item_id) && (rs.criterion_scores ?? []).length > 0
      ).length
      // Per-rubric submission is tracked in review_rubric_submissions, not reviews.status —
      // reviews.status only flips to 'submitted' when ALL rubrics are done.
      const perRubricSubmitted = (myReview?.review_rubric_submissions ?? []).length > 0
      const status = perRubricSubmitted || myReview?.status === 'submitted' ? 'submitted' : (myReview?.status ?? null)
      return {
        rubricId: r.id,
        rubricTitle: r.title,
        ratedCount,
        totalCount,
        reviewId: myReview?.id ?? null,
        status,
      }
    })
  }

  const activeReviews: Doc[] = []
  const taskPool: Doc[] = []
  const completedReviews: Doc[] = []

  for (const doc of documents) {
    const reviews = (doc.reviews ?? []) as ReviewRow[]
    const myReviews = reviews.filter(r => r.reviewer_id === userId)
    // A document can have several independent per-rubric reviews at once —
    // surface it as "active" if any rubric still needs work.
    const hasInProgress = myReviews.some(r => r.status === 'in_progress')
    const allSubmitted = myReviews.length > 0 && myReviews.every(r => r.status === 'submitted')
    if (hasInProgress) activeReviews.push(doc)
    else if (allSubmitted) completedReviews.push(doc)
    else if (assignedIds.has(doc.id)) taskPool.push(doc)
  }

  const byTitle = (a: Doc, b: Doc) => a.title.localeCompare(b.title)
  activeReviews.sort(byTitle)
  completedReviews.sort(byTitle)
  taskPool.sort(byTitle)

  // Map to client prop shapes
  const activeCards = activeReviews.map(doc => {
    const reviews = (doc.reviews ?? []) as ReviewRow[]
    const myReviews = reviews.filter(r => r.reviewer_id === userId)
    const hasGeneralComment = myReviews.some(r => typeof r.notes === 'string' && r.notes.trim().length > 0)
    const rubrics = mapRubricsWithProgress(doc)
    // Default tab: the rubric that's actively in progress, else the first assigned rubric.
    const defaultRubric = rubrics.find(r => r.status === 'in_progress') ?? rubrics[0] ?? null
    return {
      id: doc.id,
      title: doc.title,
      platform: doc.platform ?? getFileLabel(doc.file_type),
      authorName: authorOf(doc),
      discipline: disciplineOf(doc),
      ccLicense: licenseOf(doc),
      description: doc.third_party_content_disclosure ?? '',
      claimedAt: doc.created_at,
      rubrics,
      hasGeneralComment,
      sourceUrl: doc.source_url ?? null,
      courseAccessCode: doc.course_access_code ?? null,
      defaultRubricId: defaultRubric?.rubricId ?? null,
      publicReview: doc.public_review ?? false,
    }
  })

  const completedCards = completedReviews.map(doc => {
    const reviews = (doc.reviews ?? []) as ReviewRow[]
    const submittedReviews = reviews.filter(r => r.reviewer_id === userId && r.status === 'submitted')
    const latestSubmitted = submittedReviews.reduce<ReviewRow | null>(
      (latest, r) => !latest || (r.submitted_at ?? '') > (latest.submitted_at ?? '') ? r : latest,
      null
    )
    return {
      id: doc.id,
      title: doc.title,
      platform: getFileLabel(doc.file_type),
      authorName: authorOf(doc),
      discipline: disciplineOf(doc),
      rubrics: mapRubrics(doc).map(r => ({ rubricId: r.id, rubricTitle: r.title })),
      completedAt: latestSubmitted?.submitted_at ?? doc.created_at,
      reviewUrl: `/author/feedback/${doc.id}?from=reviewer&view=report`,
      publicReview: doc.public_review ?? false,
    }
  })

  const taskCards = taskPool.map(doc => ({
    id: doc.id,
    title: doc.title,
    platform: getFileLabel(doc.file_type),
    authorName: authorOf(doc),
    discipline: disciplineOf(doc),
    ccLicense: licenseOf(doc),
    description: doc.third_party_content_disclosure ?? '',
    submittedAt: doc.created_at,
    publicReview: doc.public_review ?? false,
    rubrics: mapRubrics(doc).map(r => ({ rubricId: r.id, rubricTitle: r.title })),
  }))

  return { activeCards, completedCards, taskCards }
}

export async function ReviewerDashboard({ userId, displayName }: Props) {
  const supabase = await createClient()
  const mine = await loadMyAssignments()

  if (mine === null) {
    const cards = await legacyCards(supabase, userId)
    return <ReviewerDashboardClient displayName={displayName} {...cards} />
  }

  if (!mine.ok) {
    if (mine.error.code === 'NOT_AUTHENTICATED') redirect('/login')
    return (
      <ReviewerDashboardClient
        displayName={displayName}
        source="contract"
        error={mine.error}
        activeCards={[]}
        completedCards={[]}
        taskCards={[]}
      />
    )
  }

  // Book details and progress, when the review service knows the books (sample books have no rows).
  let documents: Doc[] = []
  let detailsFailed = false
  try {
    documents = await getAllDocumentsWithRubrics(supabase)
  } catch (error) {
    console.error('Could not load book details for the reviewer dashboard', error)
    detailsFailed = true
  }

  const cards = cardsFromContract(mine.data, documents, userId)
  return <ReviewerDashboardClient displayName={displayName} source="contract" notices={mine.notices} detailsFailed={detailsFailed && mine.data.length > 0} {...cards} />
}
