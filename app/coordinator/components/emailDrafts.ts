import type { Book, BookRubric, Contact, IsoDay, Page } from '@/lib/coordinator/types'
import { formatDay, pageLabel } from './coordinatorFormat'

// Email drafts the coordinator sends from their own email app (ST-5, ST-10,
// ST-1). The platform never sends these; it shows the draft, with Copy and a
// mailto: link, and records that it was shown with logContact.

export interface EmailDraft {
  /** What the draft is for, as a heading. */
  title: string
  /** Recipients, who go in BCC. */
  to: { name: string; email: string }[]
  subject: string
  body: string
}

export interface DraftContext {
  /** The site's origin, for the platform and sign-up links. */
  origin: string
}

function pagesLine(pages: string[] | null, bookPages: Page[]) {
  if (pages === null) return 'the whole book'
  const labels = pages.map(url => pageLabel(bookPages.find(p => p.url === url) ?? { url, title: null }))
  return labels.length === 1 ? labels[0] : `${labels.length} pages: ${labels.join(', ')}`
}

/** ST-5: ask one or more candidates whether they can review. */
export function availabilityDraft(
  { origin }: DraftContext,
  book: Book,
  rubric: BookRubric,
  people: Contact[],
  pages: string[] | null,
  dueAt: IsoDay | null,
): EmailDraft {
  const anyWithoutAccount = people.some(p => p.userId === null)
  const lines = [
    'Hello,',
    '',
    `Would you be available to review “${book.title}” for the ${rubric.rubricTitle} rubric?`,
    '',
    `Scope: ${pagesLine(pages, book.pages)}.`,
    dueAt ? `Due date: ${formatDay(dueAt)}.` : 'Due date: to be agreed.',
    `Platform: ${origin}/reviewer`,
    ...(anyWithoutAccount ? [`If you do not have an account yet, sign up at ${origin}/login with this email address.`] : []),
    '',
    'Please reply to this email to let me know.',
    '',
    'Thank you,',
  ]
  return {
    title: 'Ask availability',
    to: people.map(p => ({ name: p.name, email: p.email })),
    subject: `Availability to review “${book.title}” (${rubric.rubricTitle})`,
    body: lines.join('\n'),
  }
}

/** The mailto: link for a draft: recipients in BCC so they do not see each other. */
export function mailtoHref(draft: EmailDraft) {
  const params = new URLSearchParams({
    bcc: draft.to.map(t => t.email).join(','),
    subject: draft.subject,
    body: draft.body,
  })
  // URLSearchParams encodes spaces as "+", which email apps show literally.
  return `mailto:?${params.toString().replace(/\+/g, '%20')}`
}
