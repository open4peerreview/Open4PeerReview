// Single source of truth for which OER Hub origins the extension treats as
// "the platform" — used by content.ts (Console-redirect guard) and
// dashboard.ts (auth-sync guard). The manifest's *.vercel.app host permission
// is necessarily broad; this narrows it at runtime to our actual deployments.

const ALLOWED_HOSTNAMES = ['open4-peer-review.vercel.app', 'localhost'];

// Vercel preview-deployment hostnames for this project/team, e.g.
// open4-peer-review-<branch-or-hash>-open4-peer-review.vercel.app.
const PREVIEW_HOSTNAME_RE = /^open4-peer-review-[a-z0-9-]+-open4-peer-review\.vercel\.app$/;

export function isAllowedPlatformHostname(hostname: string): boolean {
  return ALLOWED_HOSTNAMES.includes(hostname) || PREVIEW_HOSTNAME_RE.test(hostname);
}

export function isAllowedPlatformOrigin(origin: string): boolean {
  try {
    return isAllowedPlatformHostname(new URL(origin).hostname);
  } catch {
    return false;
  }
}
