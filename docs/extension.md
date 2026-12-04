# Chrome Extension — OER Review Console

The extension injects the O4PR review console directly into OER content shown in
the [OLI Torus](https://oli.cmu.edu) authoring environment, so reviewers can
annotate and score in place. It is a **Chrome MV3** extension and a fully
separate build from the Next.js app, but it shares the same Supabase backend
(see [architecture.md](architecture.md)).

Source layout:

```
extension/
  manifest.json          ← MV3 manifest
  build.mjs              ← esbuild build script (also injects per-env site/Supabase URL + key)
  package.mjs            ← zips dist/ → open4-peer-review-extension.zip (uses `archiver`)
  extensioninstall.txt   ← dev load notes
  src/
    background.ts        ← MV3 service worker (auth, Supabase REST, screenshots)
    content.ts           ← injected review UI + text anchoring (large)
    dashboard.ts         ← runs on the web app; forwards the session to background
    allowedHosts.ts      ← single source of truth for which OER Hub origins count as "the platform"
    popup.ts / popup.html← toolbar popup
    types.ts             ← shared message-protocol types
    fonts/               ← Lato + Newsreader woff2 (inlined into content build)
```

---

## The manifest (MV3)

`extension/manifest.json` (`manifest_version: 3`, name "OER Review Console"):

```json
{
  "permissions": ["activeTab", "tabs", "storage", "scripting", "webNavigation", "cookies"],
  "host_permissions": [
    "https://proton.oli.cmu.edu/*",
    "https://open4-peer-review.vercel.app/*",
    "https://*.vercel.app/*",
    "http://localhost:3000/*",
    "<all_urls>"
  ],
  "background": { "service_worker": "background.js", "type": "module" },
  "content_scripts": [
    { "matches": ["https://proton.oli.cmu.edu/*"], "js": ["content.js"], "run_at": "document_idle" },
    { "matches": ["https://open4-peer-review.vercel.app/*", "https://*.vercel.app/*", "http://localhost:3000/*"],
      "js": ["dashboard.js"], "run_at": "document_idle" }
  ],
  "action": { "default_popup": "popup.html", "default_title": "OER Review Console" }
}
```

- `content.js` runs on Torus (`proton.oli.cmu.edu`); `dashboard.js` runs on the
  web app origins (to sync auth).
- There is no `web_accessible_resources` key.

---

## Shadow DOM isolation

The content script renders its entire review console inside a **Shadow DOM** so
that Torus's page CSS cannot leak into the panel and the panel's CSS cannot leak
out onto the page.

- A host element `#oer-review-host` is appended to the page
  (`content.ts` ~L2737) with `position: fixed` and a very high `z-index` so it
  survives whatever CSS the host page applies.
- `host.attachShadow({ mode: 'open' })` (`content.ts` ~L2766) creates the shadow
  root; the panel markup plus a scoped `<style>` block (including `@font-face`
  rules for the bundled woff2 fonts) live entirely inside it.
- All internal DOM lookups go through the shadow root, never `document`.

It's a **hybrid** model: the console *chrome* lives in the shadow root, but the
in-text artifacts it must position over the real content — highlight `<mark>`s,
hotspot markers, the annotation tooltip/popup — are injected into the **page
DOM**. Click handlers explicitly ignore the extension's own nodes
(`#oer-review-host`, `#oer-ann-popup`, `#oer-ann-tooltip`, `#oer-toast`,
`#oer-hotspot-banner`) so page clicks and panel clicks don't cross-fire.

---

## Separate build pipeline

The extension is bundled with **esbuild** via `extension/build.mjs` — completely
independent of `next build`. `esbuild` is a devDependency.

- Four entry points, all output to `extension/dist/`:
  `background.ts` → `background.js` (ESM service worker),
  `content.ts` → `content.js` (IIFE),
  `popup.ts` → `popup.js` (IIFE),
  `dashboard.ts` → `dashboard.js` (IIFE).
- `target: 'chrome120'`, `sourcemap: true`, `minify: false`.
- `manifest.json` and `popup.html` are copied into `dist/`; woff2 fonts are
  inlined via esbuild's `dataurl` loader on the `content`/`popup` builds.
- **The site URL and Supabase URL/anon key are injected at build time**, per
  environment, via an esbuild `define`. `build.mjs` keeps an `ENV_CONFIGS` map
  with one entry per environment (`dev`, `staging`, `production`), each
  supplying `oerhubUrl`, `supabaseUrl`, and `supabaseAnonKey`; which entry is
  used is selected by the `OERHUB_ENV` environment variable (unset/unrecognized
  falls back to `production`):
  ```js
  const mode = ENV_CONFIGS[process.env.OERHUB_ENV] ? process.env.OERHUB_ENV : 'production';
  const { oerhubUrl, supabaseUrl, supabaseAnonKey } = ENV_CONFIGS[mode];
  // …
  define: {
    __SUPABASE_URL__: JSON.stringify(supabaseUrl),
    __SUPABASE_ANON_KEY__: JSON.stringify(supabaseAnonKey),
    __OERHUB_URL__: JSON.stringify(oerhubUrl),
  }
  ```
  `background.ts` consumes all three (`declare const __SUPABASE_URL__` /
  `__SUPABASE_ANON_KEY__` / `__OERHUB_URL__`); `content.ts` consumes only
  `__OERHUB_URL__`.

### Build modes

| Command | `OERHUB_ENV` | Site URL | Supabase project |
| --- | --- | --- | --- |
| `npm run build:ext:dev` | `dev` | `http://localhost:3000` | local Supabase CLI stack (well-known local anon key) |
| `npm run build:ext:staging` | `staging` | `https://open4-peer-review-git-main-open4-peer-review.vercel.app` | "O4PR Staging" |
| `npm run build:ext` (default) | unset → `production` | `https://open4-peer-review.vercel.app` | "O4PR Production" |

`npm run watch:ext` / `watch:ext:dev` rebuild on change (dev mode). Pick the
build command that matches whichever OER Hub deployment you're actually
testing against — a `dev`-built extension talking to a `production`-built app
(or vice versa) won't authenticate, since the Supabase project differs.

Build/load for local dev:

```bash
npm run build:ext:dev   # OERHUB_ENV=dev → localhost:3000 + local Supabase stack
# chrome://extensions → enable Developer mode → "Load unpacked" → extension/dist
```

---

## Packaging & publishing

The extension has **never been approved or published on the Chrome Web
Store** — submission is postponed. Testers install the packaged zip unpacked
(see "Installing & updating (testers)" below); `PRIVACY.md` is written to
also cover a future public Chrome Web Store release, but that release hasn't
happened yet.

Packaging is scripted:

```bash
npm run package:ext     # build.mjs + package.mjs → extension/open4-peer-review-extension.zip
```

`extension/package.mjs` uses `archiver` to zip the **contents** of
`extension/dist/` (entries at the archive root, not nested under `dist/`) into
`extension/open4-peer-review-extension.zip`. **Neither `extension/dist/` nor
the zip is committed** — both are generated (`npm run build:ext` /
`npm run package:ext`) and gitignored.

Publishing a GitHub Release (tag `vMAJOR.MINOR.PATCH`, optionally with a
pre-release suffix like `v1.0.0-rc.1`) runs `.github/workflows/release.yml`,
which packages the extension (production build) and attaches the zip to the
release as `open4-peer-review-extension.zip`. Pre-releases get the zip
attached but don't touch the `production` branch; full releases also
fast-forward `production` to the tagged commit. See
[config-and-environment.md](config-and-environment.md) for the full branch →
environment flow.

To publish a new version for testers:

1. Bump `version` in `extension/manifest.json`.
2. Tag and publish a GitHub Release — the release workflow builds and attaches
   `open4-peer-review-extension.zip` automatically (see above). Testers pick
   it up via the steps below; there's no separate manual zip/share step.

### If we submit to the Chrome Web Store later

Not current practice — kept here so the steps exist when/if the team decides
to submit:

1. Upload the built zip in the Chrome Web Store Developer Dashboard.
2. Write/update the store listing and data-privacy declarations to match
   what the extension actually collects (see `PRIVACY.md`).
3. Submit for review.

> 📌 **Chrome Web Store account note.** Submitting requires a Chrome Web
> Store **developer account** for the project — none exists yet, so this
> would need to be created and owned as a shared team credential, not a
> personal account. Decide and document ownership *before* the first
> submission, since ownership of a published listing can't be casually moved
> afterward; keep the account details in the team's secret store rather than
> in this repo.

---

## Installing & updating (testers)

Until the extension is published to the Chrome Web Store, testers load it as
an unpacked extension, pointed at the production build:

1. Download the latest zip:
   https://github.com/open4peerreview/Open4PeerReview/releases/latest/download/open4-peer-review-extension.zip
2. Unzip it, replacing the old extracted folder if you're updating. Extracting
   (on Windows, right-click → Extract All) creates a folder named
   `open4-peer-review-extension` — that's the folder to load in
   `chrome://extensions` and the one to replace when updating.
3. In `chrome://extensions`, find "OER Review Console" and click **Reload**
   (first-time install: enable Developer mode → "Load unpacked" → select the
   unzipped folder instead).
4. Sign in again if prompted.

To update to a newer release, repeat steps 1–4 — downloading and unzipping
over the existing folder is enough; Chrome picks up the change on reload.

---

## `<all_urls>` host permission — worth narrowing

The manifest's `host_permissions` list already scopes the content scripts to the
hosts that matter (`proton.oli.cmu.edu`, the app's Vercel origins, localhost) —
but it **also** includes `<all_urls>` (and a broad `https://*.vercel.app/*`).
`<all_urls>` grants access to every site the user visits, enlarges the review
surface, slows Chrome Web Store review, and triggers the scariest install-time
permission warning.

The extension only actually needs to run on:

- **OLI Torus** — `proton.oli.cmu.edu` (content script), and
- the **web app** origin (`open4-peer-review.vercel.app` in production, plus
  the staging and localhost origins — see [config-and-environment.md](config-and-environment.md))
  for the dashboard content script + cookie-based auth sync.

**Recommendation:** drop `<all_urls>` (and ideally the wildcard
`https://*.vercel.app/*`) from `host_permissions`, keeping only the explicit
origins. The `content_scripts[].matches` entries are already scoped, so the
`<all_urls>` grant is effectively redundant. The dashboard script already
compensates for the `*.vercel.app` breadth with a runtime allow-list — see the
next section — which is a good sign the manifest permission can be tightened
to match.

### Where allowed hosts are defined

`extension/src/allowedHosts.ts` is the single source of truth for which OER
Hub origins the extension treats as "the platform" at runtime (used by
`content.ts`'s console-redirect guard and `dashboard.ts`'s auth-sync guard):

```ts
const ALLOWED_HOSTNAMES = ['open4-peer-review.vercel.app', 'localhost'];
const PREVIEW_HOSTNAME_RE = /^open4-peer-review-[a-z0-9-]+-open4-peer-review\.vercel\.app$/;
```

The regex covers Vercel preview-deployment hostnames for this project/team
(including the fixed staging URL, which matches the same pattern), so the
extension doesn't need a hardcoded list of every preview URL. This file exists
*because* the manifest's `*.vercel.app` host permission is necessarily broad —
it narrows that down to our actual deployments at runtime. If this module is
ever wrong, the content/dashboard scripts fire on every `*.vercel.app` site,
not just ours — keep it in sync with `extension/build.mjs`'s `oerhubUrl`
values whenever an environment's URL changes.

---

## Console-redirect / domain coupling — update when an environment's domain changes

The site URL for each environment lives in one place,
`extension/build.mjs`'s `ENV_CONFIGS` map (see Build modes above) — change an
environment's `oerhubUrl` there and rebuild with the matching
`build:ext*` command. Two things inside the extension consume that single
value, so they stay in sync automatically once the `ENV_CONFIGS` entry is
correct:

1. **The console-redirect target (`OERHUB_URL`).** The injected panel's
   "Open Console" link is built as
   `${OERHUB_URL}/review?document=<id>&review=<id>`, where `OERHUB_URL` comes
   from the build-time `__OERHUB_URL__` define.

2. **The cookie-source domain in `background.ts`.** The auth sync reads the
   Supabase session cookies from `OERHUB_URL` as the fallback origin
   (`readSessionFromCookies(OERHUB_URL)`) — no hardcoded domain.

What does **not** update automatically, and must be changed by hand if the
*production* domain changes: `manifest.json`'s `host_permissions` /
`content_scripts` entries, and the hostname list in
`extension/src/allowedHosts.ts` (see above) — neither reads from
`build.mjs`.

Also domain-coupled: the Torus navigation filters and detection
(`{ hostContains: 'proton.oli.cmu.edu' }`, `if (!url.includes('proton.oli.cmu.edu'))`)
must track wherever Torus content is actually served.

---

## Other caveats

- **Three Supabase project refs, one per environment, injected at build
  time.** `background.ts` derives `SUPABASE_REF` from `SUPABASE_URL`
  (`new URL(SUPABASE_URL).hostname.split('.')[0]`), and `SUPABASE_URL` is the
  build-time `__SUPABASE_URL__` define — not a hardcoded literal in
  `background.ts` itself. The three project URLs/keys live in
  `extension/build.mjs`'s `ENV_CONFIGS` (see Build modes above). `dashboard.ts`
  doesn't need any of this — it scans `localStorage` for any
  `sb-*-auth-token` key and forwards the session, independent of which
  project is in play.
- **Anon keys are committed in `build.mjs` source**, one per environment
  (`supabaseAnonKey` in each `ENV_CONFIGS` entry). Anon keys are public by
  design (RLS is the real guard), so this is low-severity — but it does mean
  key rotation requires editing and redeploying `build.mjs`, not just an
  environment variable.
