# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Open4PeerReview / OER Certification Hub (Team Mask'd)

## Project Overview

The OER Certification Hub is a peer review platform for Open Educational Resources (OER), built in partnership with CMU's Open Learning Initiative (OLI) and Maricopa Community Colleges. It replaces a slow, email-based review process with an automated "Certification Hub" using standardized rubrics and digital stamps.

**Repository:** github.com/open4peerreview/Open4PeerReview
**Production (Vercel):** https://open4-peer-review.vercel.app — deploys from the `production` branch, promoted via a tagged GitHub Release. (The older `oerhub.vercel.app` and `annotation-platform-seven.vercel.app` URLs are stale.)
**Staging (Vercel):** https://open4-peer-review-git-main-open4-peer-review.vercel.app — auto-deploys from `main`; behind Vercel deployment protection, internal use only. See "Environments and releases" under Git Workflow for the full flow.
**Status:** Active development. Core review workflows are built and functional — author/reviewer dashboards, the reviewer console, the review report (author feedback view), the OER submission flow, onboarding, and settings. Current focus: a new browser-extension-based review workflow for interactive OER (starting with OLI Torus) that can't be ingested and rendered directly into the platform, plus bringing that extension's visual design in line with the platform's design tokens.
**Program:** METALS Capstone (spring–fall 2026; handover in mid-December 2026)
**Process:** Lean development with iterative Build–Measure–Learn cycles across multiple MVP releases (Discover → Ideate → Release → Rediscover)

### Hunt Statement
Our team, in partnership with Maricopa County Community Colleges and the Open Learning Initiative (OLI), will standardize the evaluation of Open Educational Resources (OER) through the development of a structured peer-review platform integrated with AI-assisted moderation, which empowers content creators to iteratively refine their materials.

For the full functional spec, feature roadmap, and rationale behind product decisions, see the team's PRD (revised frequently — check you have the current version rather than trusting a cached one). This file intentionally stays lean and describes only what's actually implemented and how the repo works today.

---

## Commands

Package manager is npm. Node scripts live in `package.json`.

### Next.js app
- `npm run dev` — start the dev server (http://localhost:3000). This is the "run demo" command.
- `npm run build` — production build (`next build`).
- `npm start` — serve the production build.
- `npm run lint` — ESLint (flat config in `eslint.config.mjs`, extends `eslint-config-next`).
- `npm run typecheck` runs next typegen && tsc --noEmit and also runs in CI. `tsconfig.json` excludes `extension/` (it has its own `extension/tsconfig.json`, checked by `npm run typecheck:ext` that runs in CI).

### Tests (Vitest)
- `npm test` — runs `vitest run` (Node environment). `vitest.config.ts` includes:
  - `features/ai-chat/__tests__/**/*.test.ts`
  - `lib/__tests__/**/*.test.ts`
  - `app/api/snapshot/__tests__/**/*.test.ts`
  - `app/api/documents/__tests__/**/*.test.ts`
  - `components/**/__tests__/**/*.test.tsx`
  - `tests/**/*.test.ts` — one folder per change, created by the `/feature` skill (`.claude/skills/feature/`); see `tests/README.md`.
- A new test file outside these paths won't run until it's added to `include`. There is no E2E/browser test layer.
- Run a single test file: `npx vitest run features/ai-chat/__tests__/promptBuilder.test.ts`
- Watch a single test: `npx vitest features/ai-chat/__tests__/promptBuilder.test.ts`
- The `@` import alias resolves to the repo root (aliased in both `tsconfig.json` and `vitest.config.ts`).

### Browser extension (separate esbuild pipeline)
- `npm run build:ext` — build the extension against **production** → `extension/dist/`.
- `npm run build:ext:dev` — build against **local** (`localhost:3000` + local Supabase stack, `OERHUB_ENV=dev`).
- `npm run build:ext:staging` — build against **staging** (`OERHUB_ENV=staging`).
- `npm run watch:ext` / `npm run watch:ext:dev` — rebuild on change.
- `npm run package:ext` — production build + zip → `extension/open4-peer-review-extension.zip` (runs `extension/build.mjs` then `extension/package.mjs`).
- Build script: `extension/build.mjs`. The target OER Hub URL is baked in at build time based on `OERHUB_ENV`, so pick the matching command for where the app is running.
- `extension/dist/`, `extension/open4-peer-review-extension.zip`, and `extension/dist.crx` are all gitignored and never committed. Run `npm run build:ext` (or `build:ext:dev`) to generate `extension/dist/` before loading it unpacked, or `npm run package:ext` for a fresh zip — don't assume any of these exist in a fresh clone, and don't try to "update" one in git.

### Local Supabase (Docker)
A local Supabase stack lives in `supabase/` (`config.toml`, `migrations/`, `seed.sql`); the `supabase` CLI is a devDependency, so use `npx supabase …`. Prefer it for any work that writes data.
- Start Docker Desktop, then `npx supabase start` (API on `:54321`, Postgres on `:54322`, Studio on `:54323`, local email inbox on `:54324`).
- `npx supabase db reset` — rebuild the local database from `supabase/migrations/` and run `seed.sql`.
- `npx supabase status` — prints the local API URL and publishable key; put those in `.env.local` as `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- `seed.sql` loads the 6 preset rubrics (ids match the hosted project) and four fake accounts — `reviewer@`, `author@`, `coordinator@`, `admin@example.test` — sharing one dev-only password defined in `seed.sql`. No other hosted data is included.
- Schema changes go in a new file under `supabase/migrations/` (e.g. `npx supabase migration new <name>`), tested locally with `db reset` before they go anywhere else.

### Environment variables
Required for the app to run (Supabase + AI):
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — used by both browser and server Supabase clients and by `proxy.ts`. Point them at either the hosted project or the local stack (see above).
- `GEMINI_API_KEY` — required by the AI chat route; optional `GEMINI_MODEL` (defaults to `gemini-2.5-flash`).

### Next.js 16 caveat (see `AGENTS.md`)
This repo is on **Next.js 16**, which has breaking changes vs. earlier versions. Notably, `middleware.ts` is replaced by **`proxy.ts`** at the repo root (Supabase SSR session refresh lives there). Consult `node_modules/next/dist/docs/` before relying on conventions from older Next.js.

---

## Repository Layout & Code-Level Architecture

Path alias `@/*` → repo root. Beyond the product-surface breakdown above, here's where things actually live:

- **`app/`** — Next.js App Router. Route groups mirror the surfaces: `author/`, `reviewer/`, `coordinator/`, `review/` (reviewer console), `dashboard/`, `login/`, `onboard/`, plus `auth/callback/route.ts`. Page-specific components sit in a co-located `components/` subfolder per route.
- **`app/api/`** — server routes:
  - `ai-chat/route.ts` — the AI assistant endpoint (Google Gemini via `@google/generative-ai`); auth-gated through Supabase.
  - `snapshot/route.ts`, `snapshot/page/route.ts`, `snapshot/[fingerprint]/route.ts` — capture/serve snapshots of submitted OER URLs (OpenStax, Pressbooks, other web pages) so they can be rendered and annotated in-platform.
  - `documents/[documentId]/resource/route.ts` — opens a submission's original resource: returns the source URL, or a freshly signed storage URL for uploaded files (stored upload URLs expire). Uses the signed-in user's client, so RLS applies.
- **`components/`** — shared UI split by altitude: `ui/` (primitives — Button, Card, Accordion, Chip, …), `patterns/` (compositions), `layout/`, `auth/`, plus `SaveStatusIndicator.tsx` at the root. Each file defines its own local `cx()` merge helper (not a shared import).
- **`features/ai-chat/`** — a self-contained feature module for the in-app AI assistant: client widget/panel/orb (`AIChatWidget`, `AIChatPanel`, `AIOrbButton`, selection detection, context badges), `server/` prompt builders (`promptBuilder.ts`, `outputSpecs.ts`), and `rubric-data/` (the 6 rubrics as paired `.json`/`.md` plus lookup/standards helpers). This is the AI-assisted-moderation piece from the Hunt Statement and is **not** described elsewhere in this file — treat this module as the source of truth for AI behavior.
- **`lib/`** — non-UI logic: `supabase/` (browser `client.ts`, `server.ts`, `index.ts`, `queries.ts`, generated `types.ts`, `useUser.ts`, `authorFeedback.ts` — author-side writes on the feedback report: "addressed" / "will address later" flags and revision notes), `anchoring/html.ts` (annotation anchoring), `design-system/token-values.ts` (the extension's flat token mirror — keep in sync with `globals.css`), `oer-platform.ts` (detect OpenStax/Pressbooks/Torus URLs, incl. Pressbooks on custom domains), `h5p.ts` (find and validate H5P embed URLs in snapshot HTML), `url-safety.ts` (server-only SSRF guard for fetching user-submitted OER URLs), `torus.ts`, `snapshot-utils.ts`, `pdf-coords.ts`, `review-save-context.tsx`.
- **`hooks/`** — `useReviewAutoSave.ts`, `useReviewTracking.ts`.
- **`types/`** — `database.types.ts` (Supabase schema types), `index.ts`.
- **`extension/`** — vanilla-TS Chrome MV3 extension (`src/background.ts`, `content.ts`, `popup.ts`, `dashboard.ts`, `types.ts`, bundled fonts); `manifest.json`; esbuild via `build.mjs`. Separate from the Next.js build — see Commands.
- **`proxy.ts`** — Next.js 16 middleware equivalent; refreshes the Supabase auth session on every request.
- **`supabase/`** — local Supabase stack: `config.toml` (ports, auth, the `documents` / `screenshots` / `openstax-snapshots` storage buckets), `migrations/` (starts from `20261125162225_remote_schema.sql`, a baseline pulled from the hosted project), `seed.sql` (preset rubrics + fake test accounts). See Commands.
- **`docs/`** — longer reference docs (architecture, database, design system, extension, frontend, config and environment). Some predate the local Supabase stack; when they disagree with the code, the code wins.

Note: `schema.sql` at the repo root is empty and unused. The schema is the migrations in `supabase/migrations/` (the baseline mirrors the hosted project) and the generated `types/database.types.ts`.

---

## User Roles

A single person may hold multiple roles simultaneously (e.g., an author for their own work and a reviewer for someone else's).

- **Author (Sarah):** Submits OER, tracks review progress, receives structured feedback, performs revisions. *Built.*
- **Reviewer (James):** Evaluates OER using a side-by-side workspace with rubric-based annotation tools. *Built* — including a separate browser-extension path for OER that can't be rendered inside the platform (see below).
- **Coordinator (Mark):** Manages the review pipeline, assigns reviewers, mediates feedback quality. *Release 1 screens built* on sample data; the backend is being connected (see Platform Structure).
- **Adopter (Educator):** Discovers certified/peer-reviewed OER through some public-facing surface — exact form isn't finalized yet (could be a public listing/landing page of certified resources, or similar). *Not yet built.* The underlying digital-stamp/certification concept is in the PRD; a separate, lower-priority read-only browser extension for surfacing certification info on external OER sites (OpenStax, Pressbooks) is also scoped but backlogged.

---

## Platform Structure (Current Implementation)

Rather than a fixed set of lettered "blocks," here's what actually exists today, organized by surface:

- **Author Dashboard** — submissions list with status tracking (Submitted, Under Review, In Revision, Certified).
- **Reviewer Dashboard** — task list (My Reviews / Completed / Task Pool). For interactive OER submissions (OLI Torus), starting or resuming a review opens a "Begin/Continue Review" modal that lets the reviewer choose between reviewing via the browser extension (on the live OER page) or via the platform's review console (viewing captured screenshots).
- **Reviewer Console** — the core annotation + rubric interface. Horizontal split: OER content on the left, rubric panel on the right. For most formats the left panel renders the actual document; for OLI Torus specifically, the left panel instead shows screenshots captured by the browser extension (see below), since that content can't be ingested/rendered directly.
- **Review Report** — read-only split-screen feedback view for authors, reusing the same OER-panel component from the Reviewer Console in a disabled/read-only mode.
- **OER Submission flow** — icon radio cards for format/scope selection, multi-page upload support.
- **Onboarding, navbar, settings modal** — built. Note: this is a simpler flow than the more elaborate multi-role/multi-stage onboarding described in the current PRD — that fuller version has not been implemented yet.
- **Coordinator Dashboard** (`app/coordinator/`) — Release 1 is built on an API contract (`docs/coordinator/`, `lib/coordinator/`): check, edit and accept a submission; find, ask and assign reviewers; follow up, reassign and close a cycle; screen one review; submit for an author; reviewer training and work for other colleges on Members. Not built yet: the district view (#43) and the college list (#44).
  - Pages and server actions (`contract-actions.ts`) get data only from `getCoordinatorApi()`, on the server. A file that imports it must not query Supabase itself; `tests/coordinator` checks this.
  - `COORDINATOR_API=mock` runs it on sample data, never on the production site. Without it the contract answers `NOT_IMPLEMENTED` and the earlier dashboard (`LegacyCoordinatorDashboard`, `actions.ts`) is shown, until the backend is connected (#48).
  - Previews without sign-in: `/dev/coordinator-dashboard`, `/dev/reviewer-dashboard`, `/dev/coordinator-ui`.
  - `CoordinatorUploadFlow`, `CoordinatorDraftCard`, `EditDraftForm`, `PendingDocActions` and `ReviewerAvailableCard` are older components that no page renders. Don't build on them.
- **Browser extension (`extension/` folder)** — a write-capable extension purpose-built for reviewing OLI Torus content. Injects a floating Shadow-DOM panel into the live Torus page, mirroring the platform's rubric interface; supports text highlights and hotspot annotations (for non-text elements); captures a screenshot on every annotation. Currently built in vanilla TypeScript with esbuild — it does not share components, build pipeline, or CSS with the Next.js app. Bringing it into visual alignment with the platform is in progress (see Design System below).
- **Read-only discovery extension** (separate from the above) — scoped in the PRD for surfacing certification badges on external OER sites, for the Adopter role. Backlogged, not started.

---

## Figma Files

### Design System
https://www.figma.com/design/Xjl43yYOIUTQ6QA1Q3dVxy/%F0%9F%8E%A8-Design-System?node-id=1-2

Figma's role is now limited to: (1) this design system foundations file, (2) specific graphics (logos, icons), and (3) occasional full design passes for pages that are complex/novel enough to benefit from designing before building (e.g. the reviewer console). Everything else is restyled directly in code.

### Product Views (legacy — not part of the active workflow)
These were used earlier in the project for Figma-first page design and are largely superseded by direct-to-code work. Kept for historical reference only:
- Block A — Submission & Dashboard: https://www.figma.com/design/VCISA1y1N5ziQt36n84hJV/%E2%9C%8D%EF%B8%8F-Author-View?node-id=0-1
- Block B — Reviewer Console: https://www.figma.com/design/Ka66r49YYnJVtF51VPN62H/%F0%9F%94%8D-Reviewer-View?node-id=0-1
- Block C — Feedback & Revision: https://www.figma.com/design/OKG2utxwz6zA28MiskYX7D/%F0%9F%8C%90-Consumer-View?node-id=0-1

---

## Design System

### Source of Truth
Tokens are defined as CSS custom properties in **`app/globals.css`**'s Tailwind v4 `@theme` block. This is the only source of truth for exact values — **never hardcode a hex code, spacing value, or font name in a component or a prompt.** Reference the semantic token name instead (e.g. `bg-surface`, `text-text-primary`, `font-heading`).

The brand palette has changed more than once during this project. If you (or a prompt) need to know "what's the current primary color," read `globals.css` directly — don't trust a value from a previous conversation, an old doc, or this file.

For non-Tailwind consumers that can't read CSS custom properties (currently: the browser extension), a flat-value mirror exists at **`lib/design-system/token-values.ts`**. This must be manually kept in sync with `globals.css` — there's no automated generation step yet, so a token change in one place doesn't propagate to the other.

### Colors — categories (see `globals.css` for exact values)
- **Surfaces** — a family of warm/cream background tones at different container levels, plus a white card surface
- **Text** — primary, secondary, muted, on-brand
- **Borders** — default and strong
- **Brand** — primary (a near-black navy) and secondary (a dark mustard/gold, with a bright yellow "container" variant)
- **Feedback** — error, success, info, each with a lighter "container" variant
- **Rating level** — exceeds / exemplifies / does-not-meet, each derived from the Brand/Feedback tokens above via `var()` reference rather than defined independently — don't add new standalone hex values here, reference the existing brand/feedback tokens
- **Selection/annotation** — amber highlight tints, used for annotation highlighting
- **Status (pipeline)** — draft, unassigned, assigned, under-review, feedback-ready, certified, not-started, in-progress, completed — used for status pills across dashboards
- **Role accents** — a distinct accent color per Author / Reviewer / Coordinator role

### Typography
- **Heading/display:** Newsreader (serif), loaded via `next/font`, with Georgia/Iowan Old Style fallback
- **Body/label:** Lato (sans-serif), loaded via `next/font`, with system-ui fallback
- **Code:** JetBrains Mono
- Scale is defined via `--text-*` tokens (display, heading, title, body, label — each with size steps), not a fixed h1–h4 scheme
- The browser extension bundles its own font files directly (since it can't use `next/font`): Lato Regular (400) and Bold (700) as static files, Newsreader as a single variable font (weight range 200–800)

### Spacing
`--spacing-1` through `--spacing-16`, defined in `globals.css` — not a 1:1 "number equals pixel value" scheme. Check the file for the current step list rather than assuming an unmodified Tailwind default scale.

### Border Radius
Five steps, `--radius-none` (0) through `--radius-full` (9999px), with sm/md/lg/xl in between.

### Elevation
Four shadow levels (`--shadow-1` through `--shadow-4`), all using a soft warm-black tint rather than a cool gray, increasing in blur/spread.

### Motion
`--transition-duration-fast/base/slow` plus a named brand easing curve (`--transition-timing-function-brand`). Used sparingly; check `globals.css` before introducing a new one-off duration or easing curve.

### Z-index
A defined scale (`--z-base` through `--z-tooltip`) — use these rather than arbitrary z-index values when layering new UI (modals, popovers, tooltips).

---

## Rubric Templates

The platform supports 6 standardized rubric templates. Each is loaded dynamically as JSON based on the reviewer's assigned task:

1. **Accessibility** (8 criteria: text structure, color contrast, alt text, multimedia, interactive elements, tables, links, technical format)
2. **Copy Editing** (10 criteria: grammar, spelling, punctuation, style guide, consistency, clarity, formatting, citations, cross-references, inclusive language)
3. **Copyright** (8 criteria: licensing, third-party content, attribution, fair use, license compatibility, public domain, status communication, permissions)
4. **Disciplinary Appropriateness** (7 criteria: accuracy, currency, completeness, scholarly rigor, college-level appropriateness, source quality, assessment quality)
5. **eLearning Review** (9 criteria: usability, technical support, mobile accessibility, LMS integration, data privacy, cost/sustainability, accessibility integration, pedagogical effectiveness, learning analytics)
6. **Universal Design for Learning** (8 criteria: representation, expression, engagement, expectations/feedback, collaboration, metacognition, equity/bias, OER-specific UDL)

---

## Design-to-Code Workflow

Figma-first page design is no longer the default — there's no static-UI phase and no mock-data layer. Pages and components are restyled/built directly in code, iterated against the live Vercel preview.

Three working modes, chosen based on how much is already known:

1. **Direct to Claude Code** — for small, targeted changes (single prop values, token swaps, element removal). No design discussion needed first.
2. **Design chat → Claude Code prompt** — for changes involving a design decision (new component behavior, layout tradeoffs). Talk through the decision first, then write a scoped prompt.
3. **Discovery → chat → build** — for features with meaningful unknowns in the existing codebase. Run a read-only discovery pass first (no code changes), discuss findings, then write build prompts.

Other conventions:
- Backend coordination before frontend when a feature involves schema changes — don't build UI around a schema that still needs to move.
- Work on a feature is often split into Track A (build an isolated component) and Track B (wire it into the actual page/flow) as separate, smaller prompts.
- Figma is only used up front for pages complex/novel enough to benefit from a design pass before building (see Figma Files above) — most work skips it entirely.

---

## Code Conventions

### General Rules
- Never hardcode color, spacing, or typography values — reference the semantic tokens in `app/globals.css` (or `lib/design-system/token-values.ts` for the extension). See Design System above.
- Match existing component organization: `components/ui/` for primitives, `components/patterns/` for compositions, `components/layout/` for layout components.
- The `cx()` class-merging utility is defined locally per component file, not imported from a shared `lib/utils.ts`.
- All components should handle the states relevant to their context: default, hover, focus, disabled, error, loading, empty — as applicable.

### Tech Stack
Next.js, TypeScript, Tailwind CSS v4, Supabase (database, auth, storage), Vercel (hosting/deploy).

The browser extension (`extension/`) is a separate codebase: vanilla TypeScript bundled with esbuild, Shadow DOM for style isolation, raw `fetch` calls routed through a background service worker rather than the Supabase JS SDK. It does not currently share components or a build pipeline with the Next.js app — that would require adopting a UI framework inside the extension (e.g. via Plasmo) and is a larger, deliberately deferred effort, not near-term work.

### Naming Conventions
- Component files: PascalCase (e.g., `ReviewerConsole.tsx`)
- Utility files: camelCase (e.g., `formatRubric.ts`)
- Token/CSS references: kebab-case matching the custom property names in `globals.css`

---

## Git Workflow

The team moved to a PR-based workflow in October 2026. The full guide, with commands and screenshots, is the team's "Dev Workflow + Git Hygiene" Google Doc. This section is the short version. If the two disagree, the Google Doc wins; update this section to match.

### Issues
- Every piece of work (bug, feature, design/copy change, chore, discovery) starts as a GitHub issue. Search open and closed issues first; if it exists, comment there instead.
- Use one of the three forms in `.github/ISSUE_TEMPLATE/` (Bug report / Feature request / Design, chore or discovery task); blank issues are disabled. The forms add `status/needs-triage`.
- Labels: exactly one `type/` (bug, feature, design, chore, discovery), one `priority/` (P0 breaks the core journey or blocks client testing; P1 needed soon, workaround exists; P2 polish), and at least one `area/` (ingestion, extension, review-console, report-revision, dashboards, coordinator, infra, database). Add `status/` (needs-decision, blocked, cannot-reproduce, known-limitation) and `source/` (client, internal-qa, user-testing) when they apply.
- "Done when" in the issue is the checklist the PR reviewer tests against — each item should be something you can see or click.
- Put the issue number in the branch name (`fix/42-login-bug`) and `Closes #42` in the PR description, so the issue closes when the PR is squash-merged. Bugs use `fix/`; everything else uses `feature/`.
- Triage happens at the weekly team meeting. Decisions and progress notes go in issue comments.

### Branches
- `main` is the only permanent branch. Nobody commits to it directly: every change goes through a pull request.
- Each change gets a short-lived branch cut from the latest `main`, and the branch is deleted after it merges.
  - `feature/<name>` — new functionality, or design/content updates to existing screens (e.g. `feature/reviewer-dashboard`).
  - `fix/<name>` — something that used to work and broke, or never worked as intended (e.g. `fix/login-bug`).
- Names are lowercase, hyphen-separated, short but specific.
- One purpose per branch. If you notice an unrelated problem mid-work, open a separate `fix/` branch for it. Aim to merge within days, not weeks.
- Before starting, check open branches/PRs so two branches don't edit the same files at once.
- The old `testing`, `dev`, and `design/*` branches are gone. Don't recreate them.

### Step by step
1. Start clean: `git status` shows nothing to commit.
2. `git switch main && git pull && git switch -c <branch-name>`
3. Commit at points that make sense on their own. Messages are short and start with a verb ("Fix score hydration on tab switch", "Add reviewer dashboard layout").
4. Before opening a PR, bring in the latest main: `git fetch && git merge origin/main`, then resolve any conflicts.
5. Push: `git push -u origin <branch-name>` the first time, then `git push`. Push at least at the end of each work session.
6. Open a PR against `main` only when the change is finished. Fill in `.github/pull_request_template.md`: what changed and why, how to test, screenshots if visible. For early feedback, share the preview link or a screenshot instead.
7. CI (`.github/workflows/ci.yml`: lint, type-check, extension type-check, tests, extension build, database tests) and the Vercel preview must pass. Then ask a teammate to review. You can't approve your own PR.
8. Merge with **Squash and merge**. Check that the squash title describes the whole change.
9. Clean up: `git switch main && git pull && git branch -D <branch-name> && git fetch --prune`.
10. Verify the change on the environment that `main` deploys to, then tell the team. Don't merge the next change until the previous one is verified.

### Review
- Reviewers aim to respond within two working days. Read the description, try the preview link, then read "Files changed".
- Check that the PR does what it says and nothing else, is easy to follow, and follows project conventions (e.g. semantic tokens, not hardcoded colors).
- Mark optional comments "Suggestion:". Submit with Approve, Request changes, or Comment.
- Keep PRs readable in 10–20 minutes. Split anything bigger.

### Environments and releases
- Three environments: **local** (Supabase CLI stack, Docker), **staging** ("O4PR Staging" Supabase project — `main` auto-deploys here, and this is where QA happens), **production** ("O4PR Production" Supabase project — deploys only from the `production` branch, so prod runs exactly what QA tested).
- Flow: feature/fix branch → PR (CI + Vercel preview) → squash merge to `main` (deploys staging) → publishing a GitHub Release tagged `vX.Y.Z` fast-forwards the `production` branch to that commit (Vercel deploys it) and attaches the built extension zip to the release (`.github/workflows/release.yml`). Pre-release tags (e.g. `v1.0.0-rc.1`) skip the production promotion but still get the zip attached.
- The extension has its own per-environment build mode matching these three environments (`npm run build:ext` = production, `build:ext:staging`, `build:ext:dev` = local) — see `docs/config-and-environment.md` and `docs/extension.md` for the full breakdown; don't duplicate it here.
- Testers install/update the extension from the Releases zip rather than the Chrome Web Store (not yet published): https://github.com/open4peerreview/Open4PeerReview/releases/latest/download/open4-peer-review-extension.zip — see `docs/extension.md` for the unpack/reload steps.
- The hosted Supabase projects hold **shared data**. Use the local stack (see Commands) for anything that writes data and for testing migrations. Ask before running anything that writes to a hosted project, and never apply schema changes to one directly.

### Local Supabase Safety Rules
- Don't run `supabase link`, `supabase db push`, or any command with `--linked` or `--remote` unless teammates have approved it. These can change the shared databases.
- `npx supabase db reset` erases your local data. To apply new migrations and keep it, use `npx supabase migration up`.

### Rules for AI agents (Claude Code, Cursor, etc.)
- Never commit or push to `main`, force-push, or delete remote branches. Branch protection on `main` is meant to block these too.
- Don't merge PRs. A human merges after review.
- Never commit `.env*` files, keys, or tokens. The anon key is the only Supabase key that may appear in client or extension code.
- Keep each PR to the one purpose of its branch. Note out-of-scope problems in the PR description instead of fixing them there, and open a separate issue for them.
- When opening issues or PRs, use the templates and label scheme above.
- Never publish a GitHub Release, create or move a tag, or push to the `production` branch — releasing is a deliberate, human-triggered step. See `docs/releasing.md`.
- Never run `supabase db push` or `supabase link`, or any command with `--linked` or `--remote` (see Local Supabase Safety Rules above), and never write to or modify data in either hosted Supabase project ("O4PR Staging" or "O4PR Production").

---

## Key Technical Concepts

### Reviewer Console — The Core Feature
- **Horizontal split-pane:** OER content left, rubric panel right. Supports manual resizing; for the live reviewer flow the left panel stays visible by default, while the read-only author-facing feedback view defaults to collapsed.
- **Annotation engine:** contextual menu on text selection, plus a hotspot annotation type for non-text elements (used specifically for the Torus/extension workflow). Annotations carry an optional tag — Action Item or Quick Fix — and can link to zero, one, or multiple rubric criteria (multi-criteria linking is currently tabled on the frontend, pending a junction-table backend change).
- **Rubric scoring:** per-criterion accordion with three rating states — Does Not Meet / Exemplifies / Exceeds — each with its own comment field where required.
- **Auto-save:** rating selections and annotations trigger a save; there's also a dedicated autosave pattern for the free-form General Comments field.
- **Validation:** full rubric completion is required before submission; ratings outside "Exemplifies" require at least one linked annotation or note as evidence.

### Content Rendering
OER enters the platform three ways (the submission form's source tabs: PDF / URL / Torus). Each has its own viewer and interaction elements:

- **PDF upload** — rendered with PDF.js (`PDFViewer` / `PDFViewerCanvas`). Reviewers select text to create a highlight.
- **URL submission** — `/api/snapshot` fetches and stores a snapshot of each page (one primary URL plus optional additional pages), with `lib/url-safety.ts` guarding the fetch. Platform is detected from the hostname (OpenStax, Pressbooks), or from the page HTML for Pressbooks on a custom domain such as `open.maricopa.edu`; anything else is "Other". Rendered in `HtmlViewerCanvas`, with a page selector / prev–next for multi-page submissions. Reviewers select text to create a highlight (anchored via `lib/anchoring/html.ts`).
  - **H5P activities** in OpenStax/Pressbooks pages: snapshot scripts are stripped, but the snapshot route first records each activity's embed URL (`lib/h5p.ts`) as JSON metadata in the snapshot. `HtmlViewerCanvas` mounts them (`h5pSnapshot.ts`) and `SnapshotH5pPlayers` plays them inline in the console. A reviewer can annotate a whole activity (anchor type `h5p-activity`), since its content can't be text-selected.
- **OLI Torus** (interactive, can't be ingested) — no in-platform rendering. Reviewers annotate the live Torus page through the browser extension: text highlights, plus a hotspot mode for non-text elements (bounding-box anchor); a screenshot is captured with every annotation. Back in the reviewer console, `TorusAnnotationViewer` shows those screenshots (prev/next) with the annotated region marked.

In every viewer, creating an annotation opens the annotation popup: a comment ("Describe what this evidence shows…"), an optional tag (Action Item / Quick Fix), and links to rubric criteria. Annotations not yet linked to a criterion appear under Unlinked Highlights.

Audio and image annotation (waveform / canvas overlay, per the original tech spec) — verify current implementation status before relying on it; it hasn't come up in recent build work.

### Data Integrity
- Annotations are stored with a JSONB anchor (shape varies by format, tagged with an `anchor_type` discriminator) plus a `criterion_ids[]` array supporting 0, 1, or multiple links.
- Feedback is licensed under CC BY-ND (Attribution-NoDerivs).

---

## Team

**Team Mask'd** — METALS Capstone project team

| Team Member | Primary Role | Secondary Role |
|---|---|---|
| Dimple Lin | Project Lead | Product |
| Kang Tan | Product Lead | Development |
| Monica Xu | Research Lead | Design |
| Sara Liang | Design Lead | Project |
| Allison Dayton | Development Lead | Research |

Partners: CMU Open Learning Initiative (OLI), Maricopa Community Colleges

---

## Current Project Phase

Core review workflows are built and functional: author and reviewer dashboards, the reviewer console (annotation + rubric scoring), the review report (author-facing feedback view), the OER submission flow, and a simple onboarding/settings/navbar layer.

Active focus (fall 2026):
- **Coordinator Dashboard, Release 1** — tracked in #36. The screens are on `main`, built on the API contract with sample data; connecting the backend and testing end to end is next (#48).
- **Browser extension** — the write-capable extension for annotating live OLI Torus pages (text highlights, hotspots, per-annotation screenshots), the reviewer dashboard's Begin/Continue Review entry point, and the screenshot-based panel in the review console. The extension is also being brought into visual alignment with the platform's design tokens, since it was originally built with its own hardcoded styling.
- **Ingestion** — PDF upload, URL submission (OpenStax, Pressbooks including custom domains such as `open.maricopa.edu`, detected from the page HTML), and OLI Torus, each with its own viewer and interaction elements (see Content Rendering).

Not yet started: the Adopter-facing certification surface, and the read-only OER-discovery browser extension (a separate, lower-priority extension from the one described above).