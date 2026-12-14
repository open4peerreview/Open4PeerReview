// lib/auth/redirects.ts
// Shared helpers for deciding where to send a user after an auth step.

/**
 * Only trust a same-origin relative path carried via `?next=` (for example the
 * extension's Console link bouncing through /login). The URL parser decides, not
 * a string check: it reads "\" as "/" and drops tabs and newlines, so
 * "/\evil.com" would otherwise leave the site.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/')) return null
  const here = 'http://same-origin.invalid'
  try {
    const url = new URL(raw, here)
    return url.origin === here && !url.pathname.startsWith('//') ? raw : null
  } catch {
    return null
  }
}
