// NOTE: this route serves author, reviewer, and coordinator views despite living under /author — candidate for relocation to a role-agnostic path if time allows before handoff.
import { redirect, notFound } from 'next/navigation'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getDocumentFeedback, getSignedUrl } from '@/lib/supabase/queries'
import { ConsoleRevisionView } from './ConsoleRevisionView'
import { ReportFeedbackView } from './ReportFeedbackView'

export default async function FeedbackPage({
  params,
  searchParams,
}: {
  params: Promise<{ documentId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { documentId } = await params
  const query = await searchParams
  const view = typeof query.view === 'string' ? query.view : undefined

  // Signed out (e.g. from an emailed link): come back to this exact page,
  // query included (view, from, rubric), after sign-in.
  if (!user) {
    const kept = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      for (const v of [value ?? []].flat()) kept.append(key, v)
    }
    const back = `/author/feedback/${encodeURIComponent(documentId)}${kept.size ? `?${kept}` : ''}`
    redirect(`/login?${new URLSearchParams({ next: back })}`)
  }

  try {
    const data = await getDocumentFeedback(supabase, documentId)
    const isHtml = data.document.file_type === 'html'
    const pdfUrl = isHtml || !data.document.storage_path
      ? null
      : await getSignedUrl(supabase, data.document.storage_path)

    // view=report forces the static read-only view even for an author.
    // view=console (or absent) falls back to: isAuthor → Console, else → Report.
    const renderConsole = view !== 'report' && data.isAuthor

    return (
      <main className="flex-1 min-h-0 flex flex-col">
        <Suspense fallback={null}>
          {renderConsole ? (
            <ConsoleRevisionView
              document={data.document}
              reviews={data.reviews}
              allRubrics={data.allRubrics}
              pdfUrl={pdfUrl}
              isAuthor={data.isAuthor}
              initialResponses={data.feedbackResponses}
              initialRevisionNotes={data.revisionNotes}
              initialFeedbackComments={data.feedbackComments}
            />
          ) : (
            <ReportFeedbackView
              document={data.document}
              reviews={data.reviews}
              allRubrics={data.allRubrics}
              pdfUrl={pdfUrl}
            />
          )}
        </Suspense>
      </main>
    )
  } catch {
    notFound()
  }
}
