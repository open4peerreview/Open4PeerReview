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
 * Only trust a same-origin relative path carried via `?next=` (e.g. the
 * extension's Console link bouncing through /login, or an email link's
 * `next` param). Never redirect to an absolute or protocol-relative URL.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  return raw.startsWith('/') && !raw.startsWith('//') ? raw : null
}

/** Error codes the /auth/* routes put in `/login?error=` */
export type AuthLinkError = 'link_expired' | 'link_invalid'

/** User-facing copy for each `?error=` code on the login page. */
export const AUTH_LINK_ERROR_MESSAGES: Record<AuthLinkError, string> = {
  // Supabase reports reused and tampered links as otp_expired too, so this
  // message covers both.
  link_expired: 'That link has expired or was already used. Sign in, or sign up again to get a new one.',
  link_invalid: 'That link is not valid. Sign in, or sign up again to get a new one.',
}
