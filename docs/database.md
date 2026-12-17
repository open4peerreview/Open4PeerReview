# Database

The backend is a single **Supabase Postgres** database. The web app and the
Chrome extension are both clients of it. All access from the browser uses the
**anon key**, so **Row Level Security (RLS) is the real authorization boundary.**

---

## Schema / ERD

Core hub tables: **`users`**, **`documents`**, **`rubrics`**, and **`reviews`**
(the join of a reviewer + a document + a rubric). Scores, comments, and
annotations hang off `reviews` and `rubric_items`; a separate author-feedback
loop and an AI-chat feature add their own tables.

```mermaid
erDiagram
    users ||--o{ documents : authors
    users ||--o{ reviews : "reviews as reviewer"
    documents ||--o{ reviews : "is reviewed by"
    rubrics  ||--o{ reviews : "scored against"
    rubrics  ||--o{ rubric_items : contains
    documents ||--o{ document_rubrics : "assigned rubrics"
    rubrics  ||--o{ document_rubrics : "assigned to docs"
    reviews  ||--o{ review_scores : has
    reviews  ||--o{ score_comments : has
    reviews  ||--o{ annotations : has
    reviews  ||--o{ review_events : logs
    reviews  ||--o{ review_rubric_submissions : "per-rubric submission"
    rubric_items ||--o{ review_scores : scores
    rubric_items ||--o{ score_comments : comments
    rubric_items ||--o{ annotations : "tagged with"
    documents ||--o{ document_assignments : "assigned to reviewers"
    documents ||--o{ document_acceptances : "accepted by reviewers"
    documents ||--o{ review_declines : "declined by reviewers"
    documents ||--o{ author_feedback_comments : "author feedback on"
    documents ||--o{ author_feedback_responses : "author responses on"
    documents ||--o{ revision_notes : "revision notes on"
    documents ||--o{ ai_chat_sessions : "chat about"
    ai_chat_sessions ||--o{ ai_chat_messages : contains
```

### Key tables

| Table | Purpose | Notable columns / FKs |
| --- | --- | --- |
| `users` | Identity + profile (mirrors `auth.users`) | `email`, `display_name`, `role` (enum), `roles text[]`, `institution`, `expertise_tags text[]`, `onboarding_completed`, `rubric_specializations text[]` |
| `documents` | An OER submission under review | `author_id → users`, `title`, `authors`, `subject_matter`, `file_type` (enum), `file_url`, `storage_path`, `creative_commons_license` (enum), `coordinator_upload`, `coordinator_released_at`, `is_draft`, `pages jsonb`, `platform`, `source_url`, `content_fingerprint`, `submission_scope text[]` |
| `rubrics` | A review rubric | `title`, `description`, `operational_definition`, `is_preset` |
| `rubric_items` | Criteria in a rubric | `rubric_id → rubrics`, `label`, `description`, `sort_order` |
| `document_rubrics` | Join: rubrics applied to a document | `document_id → documents`, `rubric_id → rubrics` |
| `reviews` | One reviewer's review of one document with one rubric | `document_id → documents`, `reviewer_id → users`, `rubric_id → rubrics`, `status` (enum), `general_comment`, `overall_comment`, `last_saved_at`, `submitted_at` |
| `review_scores` | Per-criterion scores | `review_id → reviews`, `rubric_item_id → rubric_items`, `score` / `criterion_scores[]` (enum), `comment` |
| `review_rubric_submissions` | Marks a rubric submitted within a review | `review_id → reviews`, `rubric_id → rubrics`, `submitted_at` |
| `score_comments` | Comments attached to a criterion score level | `review_id → reviews`, `rubric_item_id → rubric_items`, `body`, `score_level` |
| `annotations` | Anchored highlights/notes on the document | `review_id → reviews`, `rubric_item_id → rubric_items` (nullable), `anchor jsonb`, `body`, `tag` |
| `review_events` | Activity / telemetry log | `review_id → reviews`, `reviewer_id`, `event_type`, `session_id`, `data jsonb`, `occurred_at` |
| `document_assignments` | Coordinator assigns a document to a reviewer | `document_id → documents`, `reviewer_id → users`, `assigned_by → users`, `declined_at`, `decline_note` |
| `document_acceptances` | Reviewer accepts an assignment | `document_id → documents`, `reviewer_id → users` |
| `review_declines` | Reviewer declines a document | `document_id → documents`, `reviewer_id → users`, `note` |
| `author_feedback_comments` | Author's comments on a feedback target | `document_id`, `review_id`, `author_id`, `target_type` (enum), `target_id`, `body` |
| `author_feedback_responses` | Author's response status on a target | `document_id`, `review_id`, `author_id`, `target_type` (enum), `target_id`, `status` (enum) |
| `revision_notes` | Author revision notes for a document | `document_id`, `review_id` (nullable), `author_id`, `body` |
| `ai_chat_sessions` | An AI-assistant chat session | `document_id`, `review_id` (nullable), `user_id`, `role`, `rubric_name` |
| `ai_chat_messages` | Messages within a chat session | `session_id → ai_chat_sessions`, `role`, `content`, `shortcut_type` |
| `ai_chat_events` | AI-chat telemetry | `document_id`, message/session refs, event data |
| `institutions` | Standalone lookup | `name` |

### Enums

| Enum | Values |
| --- | --- |
| `user_role` | `reviewer`, `author`, `admin` |
| `review_status` | `unassigned`, `assigned`, `in_progress`, `submitted` |
| `criterion_score` | `does_not_meet`, `exemplifies`, `exceeds` |
| `file_type` | `pdf`, `html`, `image`, `audio`, `pptx` |
| `anchor_type` | `text-range`, `dom-range`, `bbox`, `timestamp` |
| `feedback_target_type` | `annotation`, `score_comment`, `general_comment`, `overall_comment`, `criterion` |
| `feedback_response_status` | `addressed`, `will_address_later` |
| `creative_commons_license` | `cc_by`, `cc_by_sa`, `cc_by_nd`, `cc_by_nc`, `cc_by_nc_sa`, `cc_by_nc_nd` |
| `expert_domain` | 17 discipline values (`agriculture` … `other`) |

> Note: `user_role` (the enum column `users.role`) does **not** include
> `coordinator`; the coordinator role is carried in the `users.roles text[]`
> array, which is what `proxy.ts` checks for role-based dashboard routing.

### Functions

- `current_user_role() → user_role` — reads the caller's role; used inside RLS
  policies.
- `review_has_submission(...)`, `rubric_submitted_for_review(...)` — submission
  guards.
- `apply_reviewer_decline()` — trigger on `review_declines`. Reviewers can only
  read `document_assignments`, so this stamps `declined_at` and `decline_note`
  for them, removes their review rows that were never started, and clears
  `coordinator_released_at` once nobody is assigned. It refuses to decline work
  that was already started.
- `is_org_coordinator_for_document(p_document_id)` — true when the caller has
  access (`access_grants`) to the college that manages the book
  (`documents.managing_institution_id`), directly or through its district. Every
  coordinator rule on reviews, scores, comments, annotations and assignments
  uses it, and the old coordinator page's actions ask it before they write.
- `release_document(p_document_id)` — RPC the old coordinator page calls to
  release a book to reviewers. Only the author can update `documents`, so this
  sets `coordinator_released_at` for the author's coordinator
  (`is_org_coordinator_for_document`) when it is empty, and nothing else. It
  refuses drafts. Remove it with the old page.
- `guard_review_approval()` — trigger on `reviews`. Only the book's coordinator
  (`is_org_coordinator_for_document`) may set `coordinator_approval` to
  `approved` or `changes_requested`, write `coordinator_note`, or change
  `coordinator_decided_at`, on insert or update. A reviewer may still set the
  approval back to `pending` and clear the note when they submit again. The
  coordinator API functions run as the database owner and are not checked.
- `guard_review_assignment()` — trigger on `reviews`. A review never changes
  `document_id`, `rubric_id` or `reviewer_id`. A new review needs
  `reviewer_may_start_review(document, rubric, reviewer)`: either an open
  assignment (not declined, removed or cancelled) of that reviewer to that book,
  for that rubric or the whole book (`rubric_id` null), or a book in the public
  pool (`submission_scope` has `public`, not a draft) that the reviewer did not
  write, with one of the book's rubrics (any preset rubric when it has none).
  Rows that already exist are not checked, so work begun without an assignment
  keeps saving. The coordinator API functions run as the database owner and are
  not checked.
- `update_torus_document_pages(...)` — RPC the extension calls to persist Torus
  page metadata.

**Ended work.** `review_work_ended(document, rubric, reviewer)` is true when the cycle is closed, or when every assignment the reviewer has for that rubric was declined, removed or cancelled. Triggers on `reviews`, `review_scores`, `score_comments`, `annotations` and `review_rubric_submissions` then refuse client writes, and skip starting a review made ahead of time. Drafts are kept. The coordinator API functions are not checked.

**Who reads books, people and files.** A book (`documents`, `document_rubrics`) is readable by its author, the coordinators who manage it, reviewers with an open assignment, anyone with a review on it, every signed-in user for a submitted book in the public pool, and admins (`can_read_document`). A row in `users`, which includes the email, is readable by the person, the coordinators of their college, the coordinators of a book they wrote, are assigned to or review, and admins (`can_read_person`). Everyone else gets a name from `person_names(ids)`, never an email. `used_subject_matters()` and `college_submitted_links()` return the two lists that need more books than the caller can read. The `documents` bucket is private: the app makes signed links, and an uploader cannot replace or delete the PDF of a book under review, also not with an upload link made earlier (`guard_stored_pdf`), and the author cannot make such a book show something else (`guard_document_file`). Books from a web page have no such lock. The exception on emails: `documents.author_email` of a book that waits for its author to join is readable with the book. A query that returns fewer rows than expected, without an error, is usually one of these rules.

---

## RLS policy overview

**RLS is the authorization layer.** The web app and the extension both connect
with the anon key, so every table that holds user data must have RLS enabled and
policies that scope rows to the authenticated user (`auth.uid()`) and/or their
role.

The pattern used across the schema:

- **Ownership scoping** — a row is visible/writable only to the user it belongs
  to, e.g. `auth.uid() = user_id` (or `= reviewer_id` / `= author_id`).
- **Parent-ownership scoping** — child rows (scores, comments, annotations,
  messages) are gated by an `EXISTS` subquery up to the owning parent row.
- **Author access to feedback** — an author reads `review_scores` and
  `score_comments` on their own document once the reviewer has submitted that
  rubric and, for a document sent to a college, the coordinator has approved the
  review. Keep the two policies (`*_select_document_author`) the same.
- **Role-based scoping** — coordinators/admins get broader access via the
  `current_user_role()` helper.

The one policy set committed to the repo is for the AI-chat feature
(`features/ai-chat/supabase/migrations/20260706_ai_chat_history.sql`) and
illustrates the ownership + parent-ownership pattern:

```sql
alter table ai_chat_sessions enable row level security;
alter table ai_chat_messages enable row level security;

create policy "Users can manage their own chat sessions"
  on ai_chat_sessions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can manage messages in their own sessions"
  on ai_chat_messages for all
  using (exists (
    select 1 from ai_chat_sessions s
    where s.id = ai_chat_messages.session_id and s.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from ai_chat_sessions s
    where s.id = ai_chat_messages.session_id and s.user_id = auth.uid()
  ));
```

The RLS policies for the **core** tables (`documents`, `reviews`,
`review_scores`, `annotations`, …) are version-controlled in
`supabase/migrations/` — the baseline migration
(`20261125162225_remote_schema.sql`) mirrors what's on the hosted project, and
later migrations layer on top. See "Migration process" below. Run
`get_advisors` (Supabase) periodically to catch tables with RLS disabled.

---

## `types/database.types.ts` is auto-generated — never hand-edit it

`types/database.types.ts` is produced by the **Supabase CLI** type generator
(recognizable by the `__InternalSupabase.PostgrestVersion` block and the
`Tables` / `TablesInsert` / `TablesUpdate` / `Enums` / `Constants` generics).

- **Do not hand-edit it.** Any manual change is lost the next time types are
  regenerated. Change the schema in Supabase, then regenerate (see below).
- The typed clients (`lib/supabase/client.ts`, `server.ts`) import `Database`
  from `@/types/database.types`, so the whole query layer is only as correct as
  this file is current.
- `lib/supabase/types.ts` is **not** a competing schema — it now just
  `export type { Database } from '@/types/database.types'` and adds hand-written
  domain types (anchor shapes like `TextRangeAnchor`, `BboxAnchor`, …). Import
  the `Database` type from `@/types/database.types`.

---

## Migration process

Schema changes are migration files in `supabase/migrations/`, applied with the
Supabase CLI — see `CLAUDE.md`'s "Local Supabase (Docker)" section for the
day-to-day commands (`npx supabase start`, `db reset`, `migration new`). CI's
`database` job (`.github/workflows/ci.yml`) rebuilds a database from every
migration plus `seed.sql` and runs the pgTAP tests in
`supabase/tests/database/` on every PR, so a broken migration fails CI before
merge.

There's also one older, separately-tracked migration outside this directory:
`features/ai-chat/supabase/migrations/20260706_ai_chat_history.sql`, from
before the top-level `supabase/` stack existed.

The process for a schema change:

1. `npx supabase migration new <name>` to create a new file under
   `supabase/migrations/`, and write the DDL (tables, columns, indexes, **and
   RLS policies**).
2. Test it locally: `npx supabase db reset` rebuilds the local database from
   every migration and `seed.sql`.
3. Regenerate the TypeScript types against the local stack:
   ```bash
   npx supabase gen types typescript --local > types/database.types.ts
   ```
4. Open a PR with the migration file and the regenerated types together, so
   the change is reviewable and CI's `database` job verifies it.
5. Once merged, the migration is applied by hand to the hosted "O4PR Staging"
   project, then to "O4PR Production" before a release that needs it — see
   [releasing.md](releasing.md). Never run `supabase link` or
   `supabase db push` (or anything with `--linked`/`--remote`) without
   teammates' approval, since those write to the shared hosted projects.
