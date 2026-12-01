# Coordinator Dashboard: frontend instructions

Set up, build and check. New here? Read [README.md](README.md) first: it explains how the work is shared and what each file is for.

## Setup

1. Get the branch and install:

   ```bash
   git fetch && git switch feature/coordinator-api-contract && npm ci
   ```

2. Start your own branch from it:

   ```bash
   git switch -c feature/coordinator-dashboard
   ```

3. Add this line to `.env.local`. Keep the lines already there.

   ```
   COORDINATOR_API=mock
   ```

4. Start the app and sign in with an account that can open `/coordinator`:

   ```bash
   npm run dev
   ```

**Real data** The sample data is fake and safe to change. Everything else in the app still uses the database in your `.env.local`, which may be production. `SubmissionModal` saves there. Test it only against the local Supabase stack (`docs/config-and-environment.md`).

## First change

Create one temporary file, `app/coordinator/contract-check/page.tsx`, and open `http://localhost:3000/coordinator/contract-check`. You should see five books in the real card component. Delete the file afterwards.

```tsx
import { getCoordinatorApi } from '@/lib/coordinator'
import { CoordinatorReviewCard } from '../components/CoordinatorReviewCard'

export const dynamic = 'force-dynamic'

export default async function ContractCheck() {
  const result = await getCoordinatorApi().getDashboard()
  if (!result.ok) return <p>{result.error.message}</p>
  return (
    <main className="p-8 space-y-3 overflow-y-auto">
      {result.data.books.map((book) => <CoordinatorReviewCard key={book.id} {...book} />)}
    </main>
  )
}
```

A write is a server action that calls the contract and refreshes the page:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { getCoordinatorApi } from '@/lib/coordinator'

export async function removeReviewer(assignmentId: string) {
  const result = await getCoordinatorApi().removeReviewer(assignmentId)
  if (result.ok) revalidatePath('/coordinator')
  return result
}
```

Return the result to the component, so it can show `error` and `notices`.

## Parts

Build in this order. Each prototype link opens the right screen.

| # | Part | Where | Stories | Sample data to try |
|---|---|---|---|---|
| 1 | [Dashboard on the contract](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-8): tabs, numbers, reviewers on each card, history | `CoordinatorDashboard`, `CoordinatorReviewCard` | ST-8, ST-9, ST-14 | `doc-active` |
| 2 | [Check and accept](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-2) | The card; `SubmissionModal` for editing | ST-2 | `doc-new` |
| 3 | [Assign](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-4): find, ask, pages, payment | A dialog from the card | ST-3, ST-4, ST-5, ST-6, ST-17 | `doc-active`, `doc-invited` |
| 4 | [Follow up and close](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-10) | The card | ST-10, ST-12 | `as-overdue`, `doc-ready` |
| 5 | [Screen one review](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-11) | `/coordinator/review/[documentId]?review=` | ST-11 | `as-submitted` |
| 6 | [Submit](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-1) | `SubmissionModal`, `DraftCard` | ST-1 | `doc-invited` |
| 7 | [Reviewer cards](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-7) | `ReviewerDashboard`, `TaskPoolCard`, `ReviewerCard` | ST-7 | User `ana` |
| 8 | [Members](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-18): training, work for other colleges | The Members table | ST-16, ST-18 | User `casey` |
| 9 | [District](https://claude.ai/artifact/158AZUpCpZ4hup3qWKWxtz#st-19): all colleges, switcher, access | The sidebar | ST-19, ST-20, ST-21 | User `dana` |
| 10 | College list, no self-chosen coordinator role | `OnboardingForm`, `SettingsModal`, `SettingsForm` | ST-15 | |

To become another user, add `COORDINATOR_MOCK_USER=dana` (or `casey`, `ana`) to `.env.local` and restart. To reset the sample data, restart.

**Part 5 and the console** need real reviews. With sample data you can build the buttons and links; the pages open when the backend is connected.

**Part 10** waits for the backend: removing the role choice before access has its own record would lock people out.

## Shared components

The prototype needed only these changes to existing files. All are optional props except one style on the coordinator's own card, so authors and reviewers see no difference.

| File | Change |
|---|---|
| `SubmissionModal` | `coordinator` prop: Author email field, hides "Submit for Review To", passes the saved id to its caller, and does not save twice when only the caller's step failed |
| `CoordinatorReviewCard` | `renderRubric`, `footer`, `defaultOpen`, `onToggle`; `flex-wrap` on the rubric row |
| `Accordion` | `onToggle` |

Two open pull requests touch the same files: [#16](https://github.com/open4peerreview/Open4PeerReview/pull/16) changes `SubmissionModal` (chapters) and [#13](https://github.com/open4peerreview/Open4PeerReview/pull/13) changes `ReportFeedbackView`. Check their state before parts 5 and 6.

## Rules

1. Get data only from `getCoordinatorApi()`. A file that imports it must not call `supabase.from()`. A test checks this.
2. Call it only on the server: in a page or an action, never in a file marked `'use client'`.
3. Show the status you receive. Do not work it out from other fields.
4. A rubric can have several reviewers. Always show a list.
5. Draft text is never available. Show the progress numbers.
6. Disable a button if you like, and still handle the error. The backend decides.
7. Emails for availability, check-in and reminders are drafts shown on the screen, with Copy and an "Open in email app" `mailto:` link. Never connect an email account. Call `logContact` once, when the draft is shown.
8. Use the components in `components/ui` and the tokens in `app/globals.css`.
9. Do not use `documents.coordinator_upload`. The current dashboard hides those books.

## Every part

Handle these five cases before you call a part done:

- **Empty** nothing to show
- **Error** show `error.message`; for `VALIDATION`, beside the input named in `error.field`
- **Notice** the action worked, and `notices` has something to tell the user
- **Waiting** the button is disabled while an action runs
- **Closed book** readable, with no actions

Then open the author and reviewer dashboards and check that nothing changed there.

## Missing or unclear items

Stop and send Kang three lines: the part, what you need, and why. The steps and the prompt for your AI agent are in [README.md](README.md).

## Outside your work

The database, permissions, automatic emails, the real backend, and what the report and the console load: Kang.

## Pull requests

Open one PR per part. Before opening it:

```bash
npm run lint && npm run typecheck && npm test
```

Add a screenshot of each of the five cases.
