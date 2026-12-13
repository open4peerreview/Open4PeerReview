# Coordinator Dashboard API contract (R1)

Build every coordinator, district and reviewer change on `getCoordinatorApi()`. `COORDINATOR_API` in `.env.local` picks what it returns, with the same functions and shapes:

- `mock`: sample data. Start here.
- `real`: the database. Every function is connected. No email is sent yet, so the functions that should send one (`assignReviewer`, `reassign`, `approveReview`, `returnReview`, `declineDocument`, `grantAccess`, and `registerSubmission` for an author without an account) return `EMAIL_NOT_SENT`. Stays off on staging and production until schema step 3 has moved the old access rules onto access grants.
- not set: every function returns `NOT_IMPLEMENTED`, so `/coordinator` shows the dashboard that exists today.

| File | What it holds |
|---|---|
| `lib/coordinator/types.ts` | Every field, status and input |
| `lib/coordinator/api.ts` | Every function signature |
| `lib/coordinator/mock/` | Sample data and the business rules, in memory |
| `lib/coordinator/real/` | The real backend: database functions in `supabase/migrations/` |
| `tests/coordinator/` | The rules as tests |

## Usage

Read in a server component. Write in a server action (a function in a file marked `'use server'`).

```ts
import { getCoordinatorApi } from '@/lib/coordinator'

const result = await getCoordinatorApi().getDashboard()
if (!result.ok) return <Alert variant="error" message={result.error.message} />
return result.data.books.map((book) => <CoordinatorReviewCard key={book.id} {...book} />)
```

- **Existing components** `Book` has every prop `CoordinatorReviewCard` needs, with the same names. A test checks this.
- **Switch user** `COORDINATOR_MOCK_USER=dana` (district), `casey` (College B's coordinator) or `ana` (a reviewer). Default: `jordan`, College A's coordinator.
- **Reset sample data** Restart the dev server. Data lives in memory, so a deployed preview can also reset between requests.
- **Production** The mock never runs when `VERCEL_ENV=production`.

## Existing code to reuse

| Need | Use | What changes |
|---|---|---|
| Submit | `SubmissionModal` | Coordinator mode: pass an empty `displayName`, add an Author email field, hide "Submit for Review To". On success it passes the new book's id to its caller, which calls `registerSubmission`. |
| Drafts | `DraftCard` | Nothing. Shown above Need Assignment. |
| Book card | `CoordinatorReviewCard` | Lists reviewers under each rubric, with the actions. |
| Layout | `DashboardShell`, `DashboardSidebar`, `TabBar`, `StatCard` | A college switcher, a Submit button (`ctaLabel`) and an Access item. A fifth tab, Closed. |
| Open the book | `ResourceLink` | Nothing. |
| Screen a review | `/coordinator/review/[documentId]`, `ReportFeedbackView`, `CoordinatorDecisionBar` | Opens the review in `?review=`. Today it always decides on the first one. |
| History | The right panel | Replaces `ActivityFeedPlaceholder`. |
| Reviewer cards | `ReviewerDashboard`, `TaskPoolCard`, `ReviewerCard` | Show only the reviewer's own rubrics, pages and due date, from `listMyAssignments`. |
| Labels | `StatusBadge`, `EXPERT_DOMAIN_LABELS`, `CC_LICENSE_LABELS` | Nothing. |

## Frontend rules

- **Data** comes only from these functions. A new file that imports `@/lib/coordinator` must not call `supabase.from()`.
- **Status** is shown as returned. Do not derive it from dates or counts.
- **Draft text** is never available. Show `progress` numbers until a review is submitted.
- **Emails** to ask availability, check in, remind a reviewer or remind an author are drafts built by the frontend and shown on the screen, with Copy for the addresses and the text, and "Open in email app", a `mailto:` link with several recipients in BCC. Never connect an email account. Call `logContact` once, when the draft is shown.
- **Notices** can arrive with a successful result. Show them; the action already worked.
- **Dates** `dueAt` and `completedOn` are calendar days (`2026-12-11`). Other times are UTC timestamps.
- **Missing values** are `null`.

A screen that needs something missing here: change this contract first.

## Reads

| Function | Returns | Story |
|---|---|---|
| `getDashboard` | One college: its books, reviewers and form choices. Without a college: the caller's own, or the first they can manage. | ST-2, ST-3, ST-8, ST-9, ST-20 |
| `getHistory` | Who did what on one book, newest first | ST-2, ST-10, ST-14 |
| `searchReviewers` | Candidates at every college for one rubric of one book, without its author | ST-4 |
| `listHomeReviewerWork` | This college's reviewers working for other colleges | ST-16 |

## Writes

Each write returns the updated book unless noted. Only someone with access to the managing college can call it. A closed cycle rejects every write except `recordTraining` and the reminders in `logContact`.

| Function | Rules | Story |
|---|---|---|
| `registerSubmission` | Call right after `SubmissionModal` saves. The submitter names the author's email and the college shown. After that, and until the author joins, only the managing college can correct the email. Emails an invite when the author has no account. The book still has to be accepted. | ST-1 |
| `updateSubmission` | Logs each changed field. The link can change before acceptance only, and not for PDFs; the new page is then read, and the save is refused if it cannot be. After acceptance a rubric can be added but not removed. | ST-2 |
| `acceptSubmission` | Once only. | ST-2 |
| `assignReviewer` | Adds one reviewer to one rubric, for all pages or some, with an optional due date. A rubric can have several. Accepts a user or an email without an account. See "Assignment checks". | ST-3, ST-6, ST-17 |
| `setDueDate` | Today or later, or `null`. Not on released or ended work. | ST-3, ST-10 |
| `removeReviewer` | Only before the reviewer starts. | ST-6 |
| `reassign` | Only unfinished work. Same rubric, pages and due date. The old draft is kept, locked and private; the new reviewer starts blank. | ST-10 |
| `approveReview` | Only a submitted review. The author sees this one review. | ST-11 |
| `returnReview` | Only a submitted review. A note is required. | ST-11 |
| `closeCycle` | With unfinished work, or a rubric without a reviewer, returns `CONFLICT` and `openWork` until called with `cancelOpenWork: true`. Released reviews stay released. Work a reviewer began without being assigned counts as unfinished work. Sends no email. | ST-12 |
| `recordTraining` | Only the reviewer's own college or its district. Today or earlier; `null` clears. Display only: it never blocks an assignment. Returns that reviewer. | ST-18 |
| `logContact` | Records that an email draft was shown. For `availability_asked` it keeps the pages and date, so Assign can be prefilled from `lastAsk`. Returns `null`. | ST-5, ST-10, ST-14 |

### Assignment checks

`assignReviewer` and `reassign` apply these in order:

1. The book is accepted and open, and uses this rubric.
2. The pages are part of the book. The due date is today or later.
3. The person has the reviewer role. An email that already has an account is refused.
4. The person is not the author.
5. The person has no current review, and no earlier draft, for this rubric of this book.
6. If the person's college is different or unknown, `compensation.paidBy` is required.
7. If `paidBy` is `home_institution`, `homeApprovalConfirmed` must be `true`. The approval happens outside the platform; the confirmation, time and coordinator are stored.

`reassign` skips 2: the pages and date stay.

## District functions

Only a district account can call these.

| Function | Rules | Story |
|---|---|---|
| `getDistrictOverview` | Every college in the district: books per tab, overdue work, coordinators | ST-19 |
| `grantAccess` | By email, to one college of the district, or to the whole district with `institutionId: null`. The person must have an account and have confirmed its sign-in email (`CONFLICT` if not). Returns the overview. | ST-21 |
| `revokeAccess` | Works at once. Not your own, and not the last district account. Returns the overview. | ST-21 |

## Reviewer functions

| Function | Rules | Story |
|---|---|---|
| `listMyAssignments` | Current work only. Declined, removed and cancelled work disappears. | ST-7 |
| `acceptDocument` | Accepts every waiting rubric of this book. A rubric assigned later asks again. | ST-6, ST-7 |
| `declineDocument` | Declines every waiting rubric of this book. A reason is required. The note is the reason's label, then `: ` and the reviewer's own note if there is one. For "Other", it is the own note alone. Other reviewers are not affected. Returns `null`. | ST-6, ST-7 |

The existing review console keeps saving and submitting reviews. It will show only assigned rubrics and pages, and submit each rubric on its own.

## Automatic emails

The backend sends these, one per event (ST-13). Each is short fixed text with a link, and never holds review content.

| When | Who gets it | Sent by |
|---|---|---|
| A reviewer is assigned, also by reassigning | That reviewer, with a sign-up link if they have no account | `assignReviewer`, `reassign` |
| A review is submitted or resubmitted | The coordinator | The existing review console |
| A review is returned | Its reviewer | `returnReview` |
| A review is released | The author, at `Book.author.email` | `approveReview` |
| A book is submitted for an author without an account | The author, as an invite | `registerSubmission` |
| Access is granted | That person | `grantAccess` |
| An author submits a book to the college | The coordinator | The existing `SubmissionModal` save |
| A reviewer declines | The coordinator, once for all its rubrics | `declineDocument` |

- **The coordinator** means every coordinator of the managing college, or its district accounts when it has none.
- **A failed email** never undoes the action. A contract function returns the notice `EMAIL_NOT_SENT`.
- **No other event sends an email.** `closeCycle`, `setDueDate` and `removeReviewer` send none.

## Statuses

### Assignment

| Value | Meaning |
|---|---|
| `awaiting_acceptance` | Assigned; the reviewer has not answered |
| `not_started` | Accepted; nothing saved yet |
| `in_progress` | Work saved; not submitted |
| `returned` | Sent back with a note |
| `submitted` | Waiting for the coordinator |
| `released` | Visible to the author |
| `declined` | Refused by the reviewer |
| `removed` | Taken off by the coordinator |
| `cancelled` | Ended when the cycle closed |

### Rubric

The words of the existing `StatusBadge`. Shows the least advanced current reviewer.

| Value | Reviewers |
|---|---|
| `unassigned` | None |
| `assigned` | `awaiting_acceptance` or `not_started` |
| `under-review` | `in_progress` or `returned` |
| `review-submitted` | `submitted` |
| `feedback-ready` | Everyone `released` |
| `published` | Everyone `released`, and the author published the report |

### Tab

A book is in every tab where it belongs.

| Value | Condition |
|---|---|
| `need-assignment` | Not accepted, or a rubric has no reviewer |
| `under-review` | A reviewer is still working or has not answered |
| `need-approval` | A review is submitted |
| `approved` | Every reviewer of every rubric is released |
| `closed` | Ended by the coordinator |

### Attention

| Value | Condition |
|---|---|
| `to_accept` | The book is not accepted |
| `unassigned` | A rubric has no reviewer |
| `overdue` | Past the due date and not submitted |
| `inactive` | No activity for 7 days (default, not yet confirmed) |
| `to_screen` | A review is submitted |

## Errors

| Code | Meaning | Screen |
|---|---|---|
| `NOT_AUTHENTICATED` | Signed out | Go to login |
| `FORBIDDEN` | Another college's data, or no access | Show the message |
| `NOT_FOUND` | Does not exist | Show the message |
| `CONFLICT` | The action no longer fits the current state | Show the message and reload |
| `VALIDATION` | A bad input, named in `field` | Show it beside the input |
| `NOT_IMPLEMENTED` | The real backend is not connected | Show the message |

## Visibility

| Person | Sees |
|---|---|
| Managing coordinator | Names, emails, colleges, progress numbers and submitted reviews of their own college's books |
| District account | The same for every college in the district. Never drafts. |
| Any coordinator, searching | Each candidate's email, expertise, completed counts, active count, next due date and training. Never which book, and never whether work was returned. |
| Reviewer's home coordinator | Book title, rubric, assigned and completed dates, payment and approval, training. No ratings, progress or review text. |
| Reviewer | Their own work |
| Author | Released reviews, without the reviewer's name. Today the report shows it; the backend change removes it. |

## Sample data

| Scenario | Where |
|---|---|
| New PDF submission, not accepted | `doc-new` |
| Two reviewers on one rubric, one from another college, paid and approved | `as-submitted`, `as-cross` |
| Overdue and inactive | `as-overdue` |
| Declined, then another reviewer; one page is uncovered | `as-declined`, `as-notstarted` |
| Submitted by a coordinator; the author has not joined | `doc-invited` |
| Returned once; an earlier reviewer was removed | `as-returned`, `as-removed` |
| Waiting for answers, one from a person without an account | `as-waiting`, `as-invited` |
| Everything released | `doc-ready` |
| Closed with one cancelled assignment | `doc-closed` |
| Another college in the district (`FORBIDDEN` for Jordan, visible to Dana) | `doc-other` |
| A college outside the district (`FORBIDDEN` for both) | `doc-x` |

## Not in this contract

- **Later** public pool, combined reports, in-platform approval and payment, cancelling a single assignment, suspending accounts, editing the college list.
- **Open** automatic email delivery (BL-002) and whether reviewers are told that coordinators see progress numbers (OQ-2). Neither changes a signature.
