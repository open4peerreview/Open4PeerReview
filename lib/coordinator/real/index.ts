// The real coordinator backend. Each read calls one database function, which checks the caller's
// access and returns one college as a snapshot (ModelData). The views shared with the sample data
// (../views.ts) turn the snapshot into the contract's shapes. Each write calls one database
// function, then reads the college again. Functions not connected yet answer NOT_IMPLEMENTED.
// Server side only: ../index.ts gives it a client made from the request's cookies.
import type { CoordinatorApi } from '../api'
import type { ModelData } from '../model'
import type { ErrorCode, Id, Result } from '../types'
import { createViews, fail, Fail } from '../views'

interface RpcError { code?: string; message: string; details?: string | null }
/** The one Supabase call this file needs: a database function, as the signed-in user. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError | null }>

export interface RealOptions {
  rpc: Rpc
  now?: () => string
}

interface Snapshot { userId: Id; institutionId: Id; data: ModelData }

/** Raised by the database functions: message = the code, detail = text safe to show. */
const RAISED: ErrorCode[] = ['NOT_AUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const notImplemented = <T>(): Promise<Result<T>> => Promise.resolve({
  ok: false, error: { code: 'NOT_IMPLEMENTED', message: 'This part of the coordinator dashboard is not available yet.' },
})

export function createRealApi({ rpc, now = () => new Date().toISOString() }: RealOptions): CoordinatorApi {
  const run = async <T>(work: () => Promise<T>): Promise<Result<T>> => {
    try {
      return { ok: true, data: await work(), notices: [] }
    } catch (e) {
      if (e instanceof Fail) return { ok: false, error: e.error }
      throw e
    }
  }

  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await rpc(fn, args)
    if (!error) return data as T
    if ((RAISED as string[]).includes(error.message)) fail(error.message as ErrorCode, error.details || 'Something went wrong.')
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

  return {
    getDashboard: (institutionId) => run(async () => {
      if (institutionId !== undefined && !UUID.test(institutionId)) fail('FORBIDDEN', 'You do not have access to this college.')
      const s = await snapshot(institutionId ?? null)
      return s.views.dashboard(s.institutionId)
    }),

    acceptSubmission: (documentId) => run(async () => {
      if (!UUID.test(documentId)) fail('NOT_FOUND', 'Book not found.')
      const institutionId = await call<Id>('coordinator_accept_submission', { p_document_id: documentId })
      const s = await snapshot(institutionId)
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

    registerSubmission: notImplemented,
    updateSubmission: notImplemented,
    assignReviewer: notImplemented,
    setDueDate: notImplemented,
    removeReviewer: notImplemented,
    reassign: notImplemented,
    approveReview: notImplemented,
    returnReview: notImplemented,
    closeCycle: notImplemented,
    recordTraining: notImplemented,
    logContact: notImplemented,
    getDistrictOverview: notImplemented,
    grantAccess: notImplemented,
    revokeAccess: notImplemented,
    listMyAssignments: notImplemented,
    acceptDocument: notImplemented,
    declineDocument: notImplemented,
  }
}
