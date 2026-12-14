import type { createClient } from '@/lib/supabase/server'
import { getDocumentFeedback, getSignedUrl } from '@/lib/supabase/queries'
import type { ReviewContent } from './CoordinatorReviewScreen'

type Supabase = Awaited<ReturnType<typeof createClient>>

/**
 * One review's ratings and comments, with the document, or null when they could
 * not be loaded, including when the service answers without that review. Call it only for a review the contract returned:
 * the contract decides who manages the book. `isCoordinator` from the query is
 * not checked here, because it compares the viewer's college with the author's,
 * which differs for a district account or a second college. The query and RLS
 * still apply their own access rules.
 */
export async function loadReviewContent(supabase: Supabase, documentId: string, reviewId: string): Promise<ReviewContent | null> {
  try {
    const data = await getDocumentFeedback(supabase, documentId)
    const reviews = data.reviews.filter(r => r.id === reviewId)
    if (reviews.length === 0) return null
    const isHtml = data.document.file_type === 'html'
    const pdfUrl = isHtml || !data.document.storage_path ? null : await getSignedUrl(supabase, data.document.storage_path)
    return {
      document: data.document,
      reviews,
      allRubrics: data.allRubrics,
      pdfUrl,
    }
  } catch (error) {
    console.error('Could not load the review content', error)
    return null
  }
}
