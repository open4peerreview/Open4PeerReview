# Releasing

How a change on `main` (staging) reaches production. See
[config-and-environment.md](config-and-environment.md) for the three
environments and [extension.md](extension.md) for the extension's build
modes. This is the runbook; `CLAUDE.md`'s "Environments and releases" section
is the short version for day-to-day reference.

`main` is not production — production is whatever the last release tagged,
and it's normal for `main` to be ahead of it. A release ships everything on
`main` up to the tagged commit, so don't publish while there's merged work
on `main` that isn't ready to ship.

## Pre-release checklist

- Everything intended to ship is merged to `main` and verified on staging
  (`https://open4-peer-review-git-main-open4-peer-review.vercel.app`).
- Any database migration the release needs is already applied to the
  production Supabase project ("O4PR Production") — migrations are applied
  by hand, staging first, then production before the release that needs
  them (see `CLAUDE.md`'s Local Supabase section and
  [database.md](database.md)).
- If `extension/` changed, `version` in `extension/manifest.json` has been
  bumped by hand — nothing in the release workflow reads or writes this
  field, so it will silently stay the same otherwise.
- Nobody else is in the middle of a release (the release workflow only runs
  one at a time, but two people drafting releases back to back can still
  ship the wrong set of commits).

## Publishing

1. On GitHub, go to **Releases → Draft a new release**.
2. Create a new tag named `vMAJOR.MINOR.PATCH` (e.g. `v1.1.0`) with the
   target set to `main`. Use a `-rc.N`-style suffix (e.g. `v1.1.0-rc.1`) and
   check **pre-release** instead if you're testing the packaged zip without
   shipping to production (see Pre-releases below).
3. Title it with the version and a short description; write release notes
   covering what changed and, if the extension changed, how testers update
   (`docs/extension.md`'s "Installing & updating" steps).
4. Leave "Set as the latest release" checked and "pre-release" unchecked,
   then publish.

Publishing fires `.github/workflows/release.yml`, which validates the tag,
fast-forwards the `production` branch to the tagged commit (full releases
only — Vercel deploys production from that branch), builds the extension,
and attaches `open4-peer-review-extension.zip` to the release.

### Pre-releases

A tag with a pre-release suffix (e.g. `v1.1.0-rc.1`), published as a
pre-release, still builds and attaches the extension zip, but the workflow
skips the `production`-branch fast-forward entirely — production is
untouched. Useful for testing the packaged zip before a real release.

Delete pre-release tags and releases once you're done with them to keep the
releases list meaningful.

## Post-release checks

- The `Release` run in the Actions tab finished green.
- The `production` branch now points at the tagged commit.
- Vercel shows a successful production deployment.
- The release has `open4-peer-review-extension.zip` attached.
- You can sign in on the production site.

## If the release workflow fails

Read the error in the Actions run — `release.yml` is written to fail loudly
rather than guess:

- **"does not match vMAJOR.MINOR.PATCH..."** — the tag name itself is
  invalid. Delete the tag/release and redo it with a valid name.
- **"is not reachable from origin/main"** — the tagged commit isn't on
  `main`. Releases must be cut from `main`.
- **"is not an ancestor of \<tag\> — pushing would not be a fast-forward"** —
  `production` has diverged from `main` (something landed on `production`
  that isn't on `main`). The workflow refuses to force-push; resolve the
  divergence before re-running the release.
- Any other failure (install, build, package, upload step) — fix the
  underlying issue, then re-run the workflow from the Actions tab, or publish
  a new patch release if re-running isn't possible.

## Rollback / fix-forward

There's no automated rollback — the workflow only moves `production` forward
(fast-forward only, confirmed above). To undo a bad release:

- **Fix forward (preferred):** merge the fix to `main`, verify on staging,
  publish a new patch release.
- **Revert on `main` first** if the bad change needs to come out rather than
  be patched, then publish a new release from the reverted `main`.
- Don't try to manually move the `production` branch backward or force-push
  it — that bypasses the same safety checks the workflow enforces, and
  `production` is not meant to be pushed to directly.
