// The real coordinator backend. Each read calls one database function, which checks the caller's
// access and returns one college as a snapshot (ModelData). The views shared with the sample data
// (../views.ts) turn the snapshot into the contract's shapes. Each write calls one database
// function, which changes the data and returns the college's snapshot in the same transaction.
// Server side only: ../index.ts gives it a client made from the request's cookies.
import type { CoordinatorApi } from '../api'
import type { ModelData } from '../model'
import type { AssignInput, ErrorCode, Id, Notice, Result } from '../types'
import { createViews, fail, Fail } from '../views'
import type { Page } from './page'

interface RpcError { code?: string; message: string; details?: string | null; hint?: string | null }
/** The one Supabase call this file needs: a database function, as the signed-in user. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError | null }>

export interface RealOptions {
  rpc: Rpc
  /** Reads the page a new link leads to; null when it cannot be read. */
  readPage: (url: string) => Promise<Page | null>
  now?: () => string
}

/**
 * institutionId is absent from the district overview; documentId comes with writes to one book.
 * invited: an email should have gone to someone without an account.
 * accepted: the assignments acceptDocument just accepted.
 */
interface Snapshot { userId: Id; institutionId: Id; documentId?: Id | null; invited?: boolean; accepted?: Id[]; data: ModelData }

/** Raised by the database functions: message = the code, detail = text safe to show, hint = the field if any. */
const RAISED: ErrorCode[] = ['NOT_AUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'VALIDATION']
/** An id as this API gives it out: lowercase. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** No email is sent yet, so the actions that should send one say so. */
const NO_EMAIL: Notice = { code: 'EMAIL_NOT_SENT', message: 'Saved, but the email could not be sent.' }

const isDay = (x: string) => {
  const d = new Date(`${x}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(x)
}
/** A day the database can read, or VALIDATION for the field. */
const day = (x: string | null, field: string, message: string) => (x === null || isDay(x) ? x : fail('VALIDATION', message, { field }))


/** The person of assignReviewer and reassign, as the database functions take it. */
const person = ({ reviewer, compensation }: Pick<AssignInput, 'reviewer' | 'compensation'>) => {
  if ('userId' in reviewer && !UUID.test(reviewer.userId)) fail('NOT_FOUND', 'Person not found.')
  if ('email' in reviewer && reviewer.institutionId !== null && !UUID.test(reviewer.institutionId)) {
    fail('VALIDATION', 'Choose a college from the list.', { field: 'institutionId' })
  }
  return {
    p_reviewer_id: 'userId' in reviewer ? reviewer.userId : null,
    p_name: 'email' in reviewer ? reviewer.name : null,
    p_email: 'email' in reviewer ? reviewer.email : null,
    p_institution_id: 'email' in reviewer ? reviewer.institutionId : null,
    p_paid_by: compensation?.paidBy ?? null,
    p_home_approval_confirmed: compensation?.homeApprovalConfirmed ?? false,
  }
}

export function createRealApi({ rpc, readPage, now = () => new Date().toISOString() }: RealOptions): CoordinatorApi {
  const run = async <T>(work: () => Promise<T>, notices: Notice[] = []): Promise<Result<T>> => {
    try {
      return { ok: true, data: await work(), notices }
    } catch (e) {
      if (e instanceof Fail) return { ok: false, error: e.error }
      throw e
    }
  }

  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await rpc(fn, args)
    if (!error) return data as T
    if ((RAISED as string[]).includes(error.message)) {
      fail(error.message as ErrorCode, error.details || 'Something went wrong.', error.hint ? { field: error.hint } : {})
    }
    // Signed-out requests run as the anonymous role, which may not call these functions.
    if (error.code === '42501') fail('NOT_AUTHENTICATED', 'Please sign in.')
    // Unexpected: keep the details in the server log, never on the page.
    console.error(`coordinator: ${fn} failed`, error)
    throw new Error('The coordinator dashboard could not load. Please try again.')
  }

  const read = async (fn: string, args: Record<string, unknown>) => {
    const s = await call<Snapshot>(fn, args)
    return { ...s, views: createViews(s.data, { userId: s.userId, now }) }
  }
  const snapshot = (institutionId: Id | null) => read('coordinator_dashboard_snapshot', { p_institution_id: institutionId })
  /** A write to one book: the book as the database left it. */
  const writeBook = async (fn: string, args: Record<string, unknown>) => {
    const s = await read(fn, args)
    return s.views.book(s.views.managed(s.documentId!))
  }

  return {
    getDashboard: (institutionId) => run(async () => {
      if (institutionId !== undefined && !UUID.test(institutionId)) fail('FORBIDDEN', 'You do not have access to this college.')
      const s = await snapshot(institutionId ?? null)
      return s.views.dashboard(s.institutionId)
    }),

    acceptSubmission: (documentId) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      const s = await read('coordinator_accept_submission', { p_document_id: documentId })
      return s.views.book(s.views.managed(documentId))
    }),

    getHistory: (documentId) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      const s = await read('coordinator_book_history', { p_document_id: documentId })
      return s.views.history(documentId)
    }),

    searchReviewers: (query) => run(async () => {
      if (!UUID.test(query.documentId)) fail('NOT_FOUND', 'Book not found.')
      const s = await read('coordinator_reviewer_search', { p_document_id: query.documentId })
      return s.views.searchReviewers(query)
    }),

    listHomeReviewerWork: (institutionId) => run(async () => {
      if (institutionId !== undefined && !UUID.test(institutionId)) fail('FORBIDDEN', 'You do not have access to this college.')
      const s = await read('coordinator_home_reviewer_work', { p_institution_id: institutionId ?? null })
      return s.views.homeReviewerWork(s.institutionId)
    }),

    registerSubmission: (documentId, input) => {
      const notices: Notice[] = []
      return run(async () => {
        if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
        if (!UUID.test(input.institutionId)) fail('FORBIDDEN', 'You do not have access to this college.')
        const s = await read('coordinator_register_submission', {
          p_document_id: documentId, p_author_email: input.authorEmail, p_institution_id: input.institutionId,
        })
        if (s.invited) notices.push(NO_EMAIL)
        return s.views.book(s.views.managed(documentId))
      }, notices)
    },

    // Fields left out (undefined) are not sent, so they do not change.
    updateSubmission: (documentId, changes) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      const args = { p_document_id: documentId, p_changes: changes }
      try {
        return await writeBook('coordinator_update_submission', args)
      } catch (e) {
        // The database checks everything first, then asks for the page of a new link.
        if (!(e instanceof Fail) || e.error.field !== 'page') throw e
      }
      const page = await readPage(changes.sourceUrl!) ?? fail('VALIDATION', 'This page could not be read.', { field: 'sourceUrl' })
      return writeBook('coordinator_update_submission', { ...args, p_page: page })
    }),

    assignReviewer: (input) => run(async () => {
      if (!UUID.test(input.documentId)) fail('NOT_FOUND', 'Book not found.')
      if (!UUID.test(input.rubricId)) fail('NOT_FOUND', 'This book does not use this rubric.')
      return writeBook('coordinator_assign_reviewer', {
        p_document_id: input.documentId, p_rubric_id: input.rubricId, p_pages: input.pages,
        p_due_at: day(input.dueAt, 'dueAt', 'Choose today or a later date.'), ...person(input),
      })
    }, [NO_EMAIL]),

    setDueDate: (assignmentId, dueAt) => run(() => writeBook('coordinator_set_due_date', {
      p_assignment_id: assignmentId, p_due_at: day(dueAt, 'dueAt', 'Choose today or a later date.'),
    })),

    approveReview: (reviewId) => run(async () => {
      if (!UUID.test(reviewId)) fail('NOT_FOUND', 'Review not found.')
      return writeBook('coordinator_approve_review', { p_review_id: reviewId })
    }, [NO_EMAIL]),

    returnReview: (reviewId, note) => run(async () => {
      if (!UUID.test(reviewId)) fail('NOT_FOUND', 'Review not found.')
      return writeBook('coordinator_return_review', { p_review_id: reviewId, p_note: note })
    }, [NO_EMAIL]),

    recordTraining: (input) => run(async () => {
      if (!UUID.test(input.reviewerId)) fail('NOT_FOUND', 'Reviewer not found.')
      const rubricId = input.training.kind === 'rubric' ? input.training.rubricId : null
      if (rubricId !== null && !UUID.test(rubricId)) fail('NOT_FOUND', 'Rubric not found.')
      const s = await read('coordinator_record_training', {
        p_reviewer_id: input.reviewerId, p_rubric_id: rubricId,
        p_completed_on: day(input.completedOn, 'completedOn', 'Choose today or an earlier date.'),
      })
      return s.views.institutionReviewer(s.views.userOf(input.reviewerId) ?? fail('NOT_FOUND', 'Reviewer not found.'))
    }),

    logContact: (input) => run(async () => {
      const documentId = 'documentId' in input ? input.documentId : null
      if (documentId !== null && !UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      const ask = input.kind === 'availability_asked' ? input : null
      if (ask && !UUID.test(ask.rubricId)) fail('NOT_FOUND', 'This book does not use this rubric.')
      await call('coordinator_log_contact', {
        p_kind: input.kind, p_document_id: documentId,
        p_assignment_id: 'assignmentId' in input ? input.assignmentId : null,
        p_rubric_id: ask?.rubricId ?? null, p_pages: ask?.pages ?? null,
        p_due_at: ask ? day(ask.dueAt, 'dueAt', 'Choose a valid date.') : null,
      })
      return null
    }),

    removeReviewer: (assignmentId) => run(() => writeBook('coordinator_remove_reviewer', { p_assignment_id: assignmentId })),

    reassign: (assignmentId, input) => run(() => writeBook('coordinator_reassign', { p_assignment_id: assignmentId, ...person(input) }), [NO_EMAIL]),

    closeCycle: (documentId, options) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      try {
        return await writeBook('coordinator_close_cycle', { p_document_id: documentId, p_cancel_open_work: options?.cancelOpenWork ?? false })
      } catch (e) {
        // The database sends what would be cancelled in the hint, which call() took for a field.
        if (e instanceof Fail && e.error.code === 'CONFLICT' && e.error.field?.startsWith('{')) {
          const { field, ...error } = e.error
          fail('CONFLICT', error.message, { openWork: JSON.parse(field) })
        }
        throw e
      }
    }),

    getDistrictOverview: () => run(async () => (await read('coordinator_district_overview', {})).views.overview()),
    grantAccess: (input) => run(async () => {
      if (input.institutionId !== null && !UUID.test(input.institutionId)) fail('FORBIDDEN', 'This college is not in your district.')
      const s = await read('coordinator_grant_access', { p_email: input.email, p_institution_id: input.institutionId })
      return s.views.overview()
    }, [NO_EMAIL]),

    revokeAccess: (grantId) => run(async () => {
      if (!UUID.test(grantId)) fail('NOT_FOUND', 'Access not found.')
      return (await read('coordinator_revoke_access', { p_grant_id: grantId })).views.overview()
    }),

    listMyAssignments: () => run(async () => {
      const s = await read('coordinator_my_assignments', {})
      return s.views.mine().map(s.views.myView)
    }),
    acceptDocument: (documentId) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      const s = await read('coordinator_accept_document', { p_document_id: documentId })
      return s.views.mine().filter((a) => s.accepted?.includes(a.id)).map(s.views.myView)
    }),

    declineDocument: (documentId, note) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      await call('coordinator_decline_document', { p_document_id: documentId, p_note: note })
      return null
    }, [NO_EMAIL]),
  }
}
