// lib/auth/redirects.ts
// Shared helpers for deciding where to send a user after an auth step.
// Used by the login page, proxy.ts, app/page.tsx and the /auth/* route handlers
// so the role → dashboard rule lives in exactly one place.

/** The dashboard a user with these roles lands on. */
export function dashboardForRoles(roles: string[]): string {
  if (roles.includes('coordinator')) return '/coordinator'
  if (roles.includes('author')) return '/author'
  return '/reviewer'
}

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

/** Where a password-reset link leads once it is verified. */
export const RESET_PASSWORD_PATH = '/auth/reset-password'

/**
 * Where a link that could not be verified leads: a reset link to the page that
 * sends a new one, anything else to /login.
 */
export function failedLinkPath(error: AuthLinkError, isReset: boolean): string {
  return `${isReset ? '/auth/forgot-password' : '/login'}?error=${error}`
}

/** Error codes the /auth/* routes put in `?error=` */
export type AuthLinkError = 'link_expired' | 'link_invalid'

/** User-facing copy for each `?error=` code on the login page. */
export const AUTH_LINK_ERROR_MESSAGES: Record<AuthLinkError, string> = {
  // Supabase reports reused and tampered links as otp_expired too, so this
  // message covers both.
  link_expired: 'That link has expired or was already used. Sign in, or sign up again to get a new one.',
  link_invalid: 'That link is not valid. Sign in, or sign up again to get a new one.',
}

/** The message for a `?error=` value, or null for anything that is not one of our codes. */
export function authLinkErrorMessage(code: string | null): string | null {
  return code !== null && Object.hasOwn(AUTH_LINK_ERROR_MESSAGES, code)
    ? AUTH_LINK_ERROR_MESSAGES[code as AuthLinkError]
    : null
}
