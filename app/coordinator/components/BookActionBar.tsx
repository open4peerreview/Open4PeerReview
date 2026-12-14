'use client'

import type { Book } from '@/lib/coordinator/types'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { formatDate } from './coordinatorFormat'

export type BookAction = 'accept' | 'edit' | 'remind_author' | 'author_email' | 'close'

export interface BookActionBarProps {
  book: Book
  onAction?: (action: BookAction, book: Book) => void
  busyAction?: BookAction | null
  /** Which actions to offer. Default: all. Parts of #39 wire them one at a time. */
  available?: BookAction[]
}

/**
 * The book-level part of the card, below the rubrics: accept a new submission,
 * edit it, remind an author who has not joined or correct their email, close
 * the cycle, or show that it is closed. One place for book actions instead of
 * buttons spread across the card.
 */
export function BookActionBar({ book, onAction, busyAction = null, available }: BookActionBarProps) {
  const act = (a: BookAction) => () => onAction?.(a, book)
  const btn = (a: BookAction, label: string, variant: 'primary' | 'secondary' | 'text') => (available && !available.includes(a)) ? null : (
    <Button
      size="sm"
      variant={variant}
      loading={busyAction === a}
      disabled={busyAction !== null && busyAction !== a}
      onClick={act(a)}
    >
      {label}
    </Button>
  )
  const authorPending = book.author.userId === null

  if (book.closedAt) {
    return (
      <Banner tone="neutral" title={`Closed on ${formatDate(book.closedAt)}`}>
        This cycle is read only. Released reviews stay visible to the author.
      </Banner>
    )
  }

  // ST-1: the author was named by someone else and has not signed up with that email.
  const authorLine = authorPending && (
    <p className="text-body-sm text-text-secondary">
      Author {book.author.name ? `${book.author.name}, ` : ''}{book.author.email}: <span className="font-semibold">Not joined yet.</span>
      {' '}The book and its reports appear on their dashboard once they sign up with this email.
    </p>
  )
  const authorButtons = authorPending && (
    <>
      {btn('remind_author', 'Remind author', 'secondary')}
      {btn('author_email', 'Correct author email', 'text')}
    </>
  )

  if (!book.acceptedAt) {
    return (
      <div className="flex flex-col gap-3">
        <Banner
          tone="warning"
          title="New submission: check it, then accept"
          action={<>{btn('edit', 'Edit details', 'secondary')}{btn('accept', 'Accept submission', 'primary')}</>}
        >
          Reviewers can be assigned once the submission is accepted.
          {book.submittedBy && <> Submitted by {book.submittedBy.name}.</>}
        </Banner>
        {authorPending && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {authorLine}
            <div className="flex items-center gap-2">{authorButtons}</div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {authorLine}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-text-muted">
          Accepted {formatDate(book.acceptedAt)}
          {book.submittedBy && <> · submitted by {book.submittedBy.name}</>}
        </p>
        <div className="flex items-center gap-2">
          {authorButtons}
          {btn('edit', 'Edit', 'text')}
          {btn('close', 'Close cycle', 'secondary')}
        </div>
      </div>
    </div>
  )
}

export default BookActionBar
