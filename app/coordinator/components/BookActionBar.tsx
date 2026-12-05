'use client'

import type { Book } from '@/lib/coordinator/types'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { formatDate } from './coordinatorFormat'

export type BookAction = 'accept' | 'edit' | 'remind_author' | 'close'

export interface BookActionBarProps {
  book: Book
  onAction?: (action: BookAction, book: Book) => void
  busyAction?: BookAction | null
  /** Which actions to offer. Default: all. Parts of #39 wire them one at a time. */
  available?: BookAction[]
}

/**
 * The book-level part of the card, below the rubrics: accept a new submission,
 * edit it, remind an author who has not joined, close the cycle, or show that
 * it is closed. One place for book actions instead of buttons spread across the card.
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

  if (!book.acceptedAt) {
    return (
      <Banner
        tone="warning"
        title="New submission: check it, then accept"
        action={<>{btn('edit', 'Edit details', 'secondary')}{btn('accept', 'Accept submission', 'primary')}</>}
      >
        Reviewers can be assigned once the submission is accepted.
        {book.submittedBy && <> Submitted by {book.submittedBy.name} for {book.author.email}.</>}
        {authorPending && <> The author has not joined yet.</>}
      </Banner>
    )
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-body-sm text-text-muted">
        Accepted {formatDate(book.acceptedAt)}
        {book.submittedBy && <> · submitted by {book.submittedBy.name}</>}
        {authorPending && <> · author invited, not joined</>}
      </p>
      <div className="flex items-center gap-2">
        {authorPending && btn('remind_author', 'Remind author', 'secondary')}
        {btn('edit', 'Edit', 'text')}
        {btn('close', 'Close cycle', 'secondary')}
      </div>
    </div>
  )
}

export default BookActionBar
