# Configuration & Environment

## Environments

Three environments, each with its own Supabase project and (for the web app)
its own Vercel deployment target:

| Environment | App URL | Supabase project | Extension build |
| --- | --- | --- | --- |
| **Local** | `http://localhost:3000` | Supabase CLI local stack (Docker) | `npm run build:ext:dev` |
| **Staging** | `https://open4-peer-review-git-main-open4-peer-review.vercel.app` (auto-deploys from `main`, behind Vercel deployment protection; internal use) | "O4PR Staging" | `npm run build:ext:staging` |
| **Production** | `https://open4-peer-review.vercel.app` (deploys from the `production` branch, moved there by publishing a tagged GitHub Release) | "O4PR Production" | `npm run build:ext` (default) |

Flow: a feature/fix branch opens a PR (CI + Vercel preview) → squash merge to
`main` → staging. Publishing a GitHub Release with a tag like `vX.Y.Z` runs
`.github/workflows/release.yml`, which fast-forwards the `production` branch
to that commit (so Vercel deploys it) and attaches the packaged extension zip
to the release. Pre-release tags (e.g. `v1.0.0-rc.1`) skip the production
promotion but still get the zip attached. See
[extension.md](extension.md#build-modes) for the extension's per-environment
build commands.

Because each environment points at a different Supabase project, the
`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` values (web app)
and the equivalent build-time values in `extension/build.mjs` (extension) also
differ per environment — same variable/config-key names, different values.
**Vercel environment variables are scoped Production vs. Preview** (Vercel's
own distinction): the Production scope holds the "O4PR Production" project's
values and is used for the `production`-branch deployment; the Preview scope
(which also covers the `main` auto-deploy that serves as staging) holds the
"O4PR Staging" project's values. Local development uses `.env.local` pointed
at the local Supabase stack.

## Environment variables

| Variable | Used by | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `lib/supabase/client.ts`, `lib/supabase/server.ts`, `proxy.ts` | Supabase project URL, e.g. `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same | Supabase anon (publishable) key |
| `GEMINI_API_KEY` | `app/api/ai-chat/route.ts` | Google Gemini API key for the AI chat feature (**server-only**) |
| `GEMINI_MODEL` | `app/api/ai-chat/route.ts` | Optional Gemini model override; defaults to `gemini-2.5-flash` |

The two `NEXT_PUBLIC_SUPABASE_*` vars are `NEXT_PUBLIC_`-prefixed because
`@supabase/ssr` uses them in the browser client too. `GEMINI_API_KEY` must
**not** be `NEXT_PUBLIC_` — it is used only in the AI-chat route handler and must
never reach the browser.

There is **no committed `.env.example`**, and `.env*` is git-ignored. Locally,
create a `.env.local`; in production set them as **Vercel environment
variables**.

## Where secrets come from

- **`NEXT_PUBLIC_*` values are not secret.** The anon key is safe to expose in
  the browser *only because RLS protects the data* (see [database.md](database.md)).
- **`GEMINI_API_KEY` is secret** — keep it server-only (no `NEXT_PUBLIC_`) and
  set it only in `.env.local` / Vercel.
- **Local:** `.env.local` (never committed).
- **Production:** Vercel project → Settings → Environment Variables. Redeploy
  after changing them (`NEXT_PUBLIC_*` values are inlined at build time).
- **Service-role key:** must **never** ship to the browser or the extension. If
  a server-only workflow needs it, keep it in a server-only env var and use it
  only in Route Handlers / Server Actions.
- **Extension credentials:** the extension does **not** read these env vars at
  runtime. It gets its own, separately-maintained per-environment Supabase
  URL/anon key and app origin (`OERHUB_URL`), injected at build time from
  `extension/build.mjs`. See [extension.md](extension.md).

## Local development

### Web app

```bash
npm install
# create .env.local with NEXT_PUBLIC_SUPABASE_* (+ GEMINI_API_KEY for AI chat)
npm run dev        # Next.js dev server (http://localhost:3000)
```

Full script set (`package.json`):

| Script | Does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js dev / production build / serve |
| `npm run lint` | ESLint |
| `npm test` | Vitest (`vitest run`) — tests under `features/ai-chat/__tests__/` |
| `npm run build:ext` | Build the extension into `extension/dist/` targeting **production** (default) |
| `npm run build:ext:dev` | Same, targeting **local** (`OERHUB_ENV=dev`) |
| `npm run build:ext:staging` | Same, targeting **staging** (`OERHUB_ENV=staging`) |
| `npm run watch:ext` / `watch:ext:dev` | Rebuild the extension on change (production / local) |
| `npm run package:ext` | Build (production) + zip the extension to `extension/open4-peer-review-extension.zip` |

### Local Supabase setup

Local development uses the Supabase CLI's **local stack** (Postgres/Auth/
Storage via Docker), checked in under `supabase/` (`config.toml`,
`migrations/`, `seed.sql`) — this is the **Local** environment described
above, separate from the hosted "O4PR Staging" and "O4PR Production"
projects. A **read-only** Supabase **MCP server** is also configured in
`.mcp.json`, scoped to one of the hosted projects, for inspecting schema, RLS
policies, and advisors without needing the local stack running. Authentication
for the MCP server happens through the browser; no credentials are stored in
the file.

To run it:

```bash
npx supabase start     # local Postgres/Auth/Storage via Docker
npx supabase status    # prints the local API URL + anon key
```

The local API defaults to `http://127.0.0.1:54321` (`supabase/config.toml`),
with the same well-known local-dev anon key documented in
[extension.md](extension.md). Point `.env.local` at the printed local URL and
anon key; `npx supabase start` applies `supabase/migrations/` and
`supabase/seed.sql` automatically, so the local database comes up with schema
and seed data rather than empty. See the migration section in
[database.md](database.md) for how the migrations themselves are managed.

For quick one-off backend inspection, the read-only Supabase MCP server (or a
Supabase CLI **branch** of a hosted project) is often simpler than standing up
the full local stack.

### Quick sign-in as a seeded account (local only)

With the local stack running (`npx supabase start`, seeded from
`supabase/seed.sql`) and `.env.local` pointing `NEXT_PUBLIC_SUPABASE_URL` at
it (e.g. `http://127.0.0.1:54321`), `npm run dev` shows a **"Dev: sign in as…"**
row on `/login`: Reviewer, Author, Coordinator, Admin. One click signs in as
that `@example.test` account and lands on its dashboard (Admin lands on
`/coordinator`).

The buttons link to `GET /dev/login?as=<reviewer|author|coordinator|admin>`
(an optional `&next=/path` is kept, like on `/login`), which you can also open
directly or bookmark.

- **Guard:** both the route and the buttons check on the server that
  `NODE_ENV === 'development'` **and** `NEXT_PUBLIC_SUPABASE_URL`'s host is
  `localhost`, `127.0.0.1` or `::1` (and `VERCEL` is unset). Otherwise the
  buttons don't render and `/dev/login` returns 404 — so it never works against
  the hosted project, on Vercel previews, or in `next build`/`next start`.
  Logic lives in `lib/dev-login.ts`; tests in `tests/dev-quick-login/`.
- **Password:** read from `DEV_SEED_PASSWORD` if set, otherwise from the
  `crypt('…')` call in `supabase/seed.sql`. Nothing extra to configure.
- **"Sign-in failed"** means the local stack isn't running or wasn't seeded:
  `npx supabase start`, then `npx supabase db reset` to re-apply the seed.

### Emails from Supabase Auth

Three templates are checked in: sign-up confirmation, password reset, and email-change
confirmation. Each links to `/auth/confirm` with a token hash, which the server verifies —
this makes the sign-up and password-reset links work in any browser, not just the one that
started the flow (unlike Supabase's default link style, which requires an active session in
that same browser). The email-change link is a partial exception — see the caveat below.

- **Local:** sign-up asks for confirmation, as on the hosted projects. Read the
  mail at http://localhost:54324. Links go to `http://localhost:3000`. The
  templates are in `supabase/templates/`. In the first seconds after
  `npx supabase start` a mail can still use Supabase's default template; sign up
  again a minute later.
- **Staging and production:** every template change made in this repo is **local only**
  until it's pasted by hand into that project's dashboard, under Authentication → Email
  Templates — merging code does not change what's actually sent. Whenever
  `supabase/templates/*.html` or the subject lines in `supabase/config.toml` change, copy
  the new HTML *and* its subject into both the staging and production dashboards:
  1. Confirm signup: the HTML from `confirmation.html`, subject from
     `[auth.email.template.confirmation]` — the link is
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`.
  2. Reset password: the HTML from `recovery.html`, subject from
     `[auth.email.template.recovery]` — same link with `type=recovery`.
  3. Change Email Address: the HTML from `email-change.html`, subject from
     `[auth.email.template.email_change]` — same link with `type=email_change`.
  4. URL Configuration → Site URL: that environment's own address. Redirect
     URLs: add `<that address>/auth/callback**`, which reset links use until
     step 2 is done.

  Until steps 1–3 are done for a given template, that email keeps Supabase's default
  link style instead. That default link only works in the browser that asked for it;
  elsewhere the page explains that the link is not valid.

- **Email-change caveat:** because `double_confirm_changes` is on
  (`supabase/config.toml`), changing an email sends **two** separate links, one to the old
  address and one to the new one, each with its own token. In testing, the **new**-address
  link works in any browser, same as sign-up/reset. The **old**-address link only works in
  a browser that already has a valid, signed-in session for that account — Supabase's
  verification for that side doesn't start a new session the way the others do, so
  `/auth/confirm`'s profile lookup fails and the page reports "that link is not valid," even
  though the link itself is fine. There's also no confirmation message either way — a
  successful click silently lands on the dashboard, so there's no way to tell "confirmed my
  side" from "the change is fully complete." Neither of these is something `/auth/confirm`
  currently handles specially; see the open follow-up items tracked for this.

## Type regeneration

`types/database.types.ts` is **generated, never hand-edited**. Whenever the
schema changes, regenerate it:

```bash
npx supabase gen types typescript --project-id <project-ref> > types/database.types.ts
```

(or `--local` when running the local stack). Commit the regenerated file with the
schema change. Code imports the `Database` type from `@/types/database.types`;
`lib/supabase/types.ts` re-exports it and adds hand-written domain types. See
[database.md](database.md).
