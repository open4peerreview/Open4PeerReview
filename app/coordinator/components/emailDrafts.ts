import type { Assignment, Book, BookRubric, Contact, IsoDay, Page } from '@/lib/coordinator/types'
import { daysUntil, formatDay, pageLabel } from './coordinatorFormat'

// Email drafts the coordinator sends from their own email app (ST-5, ST-10,
// ST-1). Every draft carries the same lines: book, rubric, scope, due date and
// the platform link, plus a sign-up line when the recipient has no account. The platform never sends these; it shows the draft, with Copy and a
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
  const lines = [
    'Hello,',
    '',
    `Would you be available to review “${book.title}” for the ${rubric.rubricTitle} rubric?`,
    '',
    `Scope: ${pagesLine(pages, book.pages)}.`,
    dueAt ? `Due date: ${formatDay(dueAt)}.` : 'Due date: to be agreed.',
    `Platform: ${origin}/reviewer`,
    ...signUpLine(origin, people),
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

/**
 * The name to greet a reviewer by. With a title (the ones `initials()` skips),
 * the whole name, since "Hello Dr.," or "Hello Patel," both read wrong; without
 * one, the first name. "Dr. Patel" → "Dr. Patel", "Ana Ruiz" → "Ana".
 */
export function greetingName(name: string) {
  const trimmed = name.trim()
  if (/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i.test(trimmed)) return trimmed
  return trimmed.split(/\s+/)[0] || trimmed
}

function signUpLine(origin: string, people: Contact[]) {
  return people.some(p => p.userId === null)
    ? [`If you do not have an account yet, sign up at ${origin}/login with this email address.`]
    : []
}

function assignmentLines(origin: string, book: Book, rubric: BookRubric, a: Assignment) {
  const pages = a.pages ? a.pages.map(p => p.url) : null
  return [
    `Book: ${book.title}`,
    `Rubric: ${rubric.rubricTitle}`,
    `Scope: ${pagesLine(pages, book.pages)}.`,
    a.dueAt ? `Due date: ${formatDay(a.dueAt)}.` : 'Due date: none set.',
    `Platform: ${origin}/reviewer`,
    ...signUpLine(origin, [a.reviewer]),
  ]
}

/** ST-10: ask a reviewer how the work is going, without pressing. */
export function checkInDraft({ origin }: DraftContext, book: Book, rubric: BookRubric, a: Assignment): EmailDraft {
  const first = greetingName(a.reviewer.name)
  const lines = [
    `Hello ${first},`,
    '',
    `I wanted to check in on your review of “${book.title}”. How is it going? If anything is unclear or in the way, let me know and I will help.`,
    '',
    ...assignmentLines(origin, book, rubric, a),
    '',
    'Thank you,',
  ]
  return {
    title: `Check in with ${a.reviewer.name}`,
    to: [{ name: a.reviewer.name, email: a.reviewer.email }],
    subject: `Checking in: your review of “${book.title}”`,
    body: lines.join('\n'),
  }
}

/** ST-10: remind a reviewer of a due date that is near or passed. */
export function reminderDraft({ origin }: DraftContext, book: Book, rubric: BookRubric, a: Assignment, today = new Date()): EmailDraft {
  const first = greetingName(a.reviewer.name)
  // The local calendar day, as the reviewer row counts it: UTC would call the
  // due date "passed" during its own evening in the Americas.
  const overdue = a.dueAt !== null && daysUntil(a.dueAt, today) < 0
  const ask = a.dueAt
    ? overdue
      ? `The due date for your review of “${book.title}” was ${formatDay(a.dueAt)}. Could you submit it as soon as you can, or tell me a date that works?`
      : `A reminder that your review of “${book.title}” is due on ${formatDay(a.dueAt)}. Please tell me if that date no longer works.`
    : `A reminder about your review of “${book.title}”. Could you tell me when you expect to submit it?`
  const lines = [
    `Hello ${first},`,
    '',
    ask,
    '',
    ...assignmentLines(origin, book, rubric, a),
    '',
    'Thank you,',
  ]
  return {
    title: `Remind ${a.reviewer.name}`,
    to: [{ name: a.reviewer.name, email: a.reviewer.email }],
    subject: `Reminder: your review of “${book.title}”${a.dueAt ? ` (due ${formatDay(a.dueAt)})` : ''}`,
    body: lines.join('\n'),
  }
}

/** ST-1: nudge an author who has not joined yet to sign up with the email the book was submitted for. */
export function authorReminderDraft({ origin }: DraftContext, book: Book, institutionName: string): EmailDraft {
  const rubrics = book.rubrics.map(r => r.rubricTitle).join(', ')
  const lines = [
    `Hello ${book.author.name || ''},`.replace(' ,', ','),
    '',
    `“${book.title}” was submitted for peer review at ${institutionName}${book.submittedBy ? ` by ${book.submittedBy.name}` : ''}.`,
    rubrics ? `Rubrics: ${rubrics}.` : null,
    '',
    `To see the reviews when they are released, please sign up at ${origin}/login with this email address (${book.author.email}).`,
    'The book and its reports then appear on your dashboard.',
    '',
    'Thank you,',
  ].filter((l): l is string => l !== null)
  return {
    title: 'Remind the author',
    to: [{ name: book.author.name, email: book.author.email }],
    subject: `Your book “${book.title}” is in peer review`,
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
