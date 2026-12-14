# Coordinator Dashboard R1: UI components

Discovery notes and the component set for the coordinator UI (parent issue #36, design pass #47).
The API contract (`docs/coordinator/`) fixes the data and rules; this covers how it looks.

**See them:** add `COORDINATOR_API=mock` to `.env.local`, run `npm run dev`, open
[`/dev/coordinator-ui`](http://localhost:3000/dev/coordinator-ui). The page uses the contract's sample
data and is never available on the production site.

## What the prototype showed

The prototype reuses today's components and shows every new piece of data as plain text. It works
as a spec, but these parts need a real design:

| Screen | In the prototype | Problem |
|---|---|---|
| Reviewer under a rubric | Four lines of prose: "Due… Pages… Rated 8 / 8. Comments 8. Spread: does not meet 1, exemplifies 6…" | Hard to scan; state, urgency and progress look the same |
| Assignment state | Grey chips ("Ready to screen", "In progress") | No visual system; `StatusBadge` only covers rubric states |
| Attention flags | All red ("To screen", "Overdue", "Inactive") | Everything looks urgent, so nothing does |
| Rubric row | One stepper per rubric | Can't show several reviewers, uncovered pages or earlier reviewers |
| Assign | Long form with checkbox cards in prose; buttons at the very bottom | Details scroll away; no structure for load or fit; payment shows as one select |
| History | Unstyled text in the right column | No time grouping, no sense of event type |
| Accept / close | Not visible as a clear step | A new submission doesn't say "accept me first" |
| Members | "Click a date to record training", but nothing looks clickable | Hidden affordance |
| Tables (Members, other colleges, All colleges, Access) | Each styled ad hoc | Four tables, four looks |
| College switcher | Native select in the sidebar | Easy to miss which college you act on |

## Components

Shared primitives go in `components/ui/`; coordinator compositions sit with the route in
`app/coordinator/components/`. All are presentational: data comes in as contract types, actions go
out as callbacks, and the page or server action calls `getCoordinatorApi()`.

| Component | Replaces | Parts | States handled |
|---|---|---|---|
| `components/ui/AssignmentStateBadge` | Grey chips | 1, 4, 5, 7 | 9 assignment states; ended ones muted |
| `components/ui/AttentionBadge` | Red chips | 1 | 5 reasons, each with its own tone; label or filter toggle with count |
| `components/ui/Banner` | Plain `Alert` text for API results | all | error, success, warning (notices), info, neutral; action slot; dismiss |
| `components/ui/DataTable` | 4 ad hoc tables | 8, 9 | empty, row click, sideways scroll |
| `ReviewProgress` | "Rated 8 / 8. Comments 8. Spread…" | 1, 4 | not accepted yet; rated bar; rating spread; counts; last active |
| `AssignmentRow` | The prose block per reviewer | 1, 3, 4 | every state; overdue; returned/declined notes; another college; no account; payment; training; busy action; read only |
| `RubricAssignments` | The stepper row | 1, 3 | 0..n reviewers; uncovered pages; last availability ask; earlier reviewers; closed |
| `BookActionBar` | (missing) | 2, 4 | new submission, open cycle, author not joined, closed |
| `CycleHistoryPanel` | `ActivityFeedPlaceholder` | 1, 2, 4 | no book open, loading, error, empty, grouped by day |
| `AssignReviewerDialog` | The long Assign form | 3 | search and filters, loading, no results, one vs several selected, invite without account, VALIDATION beside the field, other errors in the footer, busy |
| `ReviewerCandidateCard` | Checkbox card with prose | 3 | own/other/unknown college, specializes here, load numbers, already on rubric (disabled) |
| `PageScopePicker` | "Whole book" checkbox | 3 | pages can't be chosen; whole book; chosen pages; uncovered pages flagged |
| `CompensationFields` | "Who pays?" select | 3 | three payers; home approval confirmation; error |
| `CollegeSwitcher` | Native select | 9 | current college, list, keyboard close |
| `TrainingDateCell` | "Click a date" text | 8 | read only, recorded, not recorded, editing, clear, saving, error |

Helpers: `app/coordinator/components/coordinatorFormat.ts` (dates as calendar days, page labels,
payment text), tested in `tests/coordinator-ui/`.

Reused as they are: `StatusBadge` (rubric status), `Button`, `Input`, `Select`, `Checkbox`, `Radio`,
`Modal`, `DropdownMenu`, `EmptyState`, `TabBar`, `StatCard`, `DraftCard`, `ResourceLink`.

## Not built yet

- **Small dialogs**: change due date (a date popover), return a review (needs a note), decline
  (reviewer side, needs a note), close cycle with open work (shows `openWork` counts). These need a
  `NoteDialog` / `DatePopover`; `ConfirmationDialog` has no input field.
- **Reassign**: reuse `AssignReviewerDialog` with pages and due date locked.
- **Wiring**: none of these are in `CoordinatorDashboard` yet. That happens part by part (#39–#42),
  with the optional props on `CoordinatorReviewCard` described in `docs/coordinator/frontend-instructions.md`.
- **Reviewer cards (Part 7)** and **the review screening page (Part 5)**: they can use
  `AssignmentStateBadge` and `Banner`; no new components found yet.

## Questions for the contract (#38)

1. **Discipline filter options.** `ReviewerQuery.discipline` is free text, and `Dashboard` has no
   list of disciplines, so Assign can only offer the disciplines of the current results.
2. **Asking several people.** Ask availability can email several reviewers, but
   `logContact({ kind: 'availability_asked' })` doesn't say who was asked, and the history event has
   one `reviewerName`.
3. **Untitled pages.** `Page.title` is null until chapter titles exist, so the page picker shows
   host and path. Fine for now; long URLs will crowd it.
