// lib/auth/password.ts
// Rules for setting a new password, the same ones Settings applies.

export interface NewPasswordErrors { password?: string; confirm?: string }

export function newPasswordErrors(password: string, confirm: string): NewPasswordErrors {
  const errors: NewPasswordErrors = {}
  if (!password) errors.password = 'Enter a new password.'
  else if (password.length < 8) errors.password = 'Use at least 8 characters.'
  if (password !== confirm) errors.confirm = 'The passwords do not match.'
  return errors
}

/**
 * Whether this session came from an email link rather than a typed password.
 * Only then may the password be replaced without the current one; a signed-in
 * browser left open must not be enough. `amr` is in the session's claims.
 */
export function signedInByLink(claims: { amr?: unknown } | null | undefined): boolean {
  if (!Array.isArray(claims?.amr) || claims.amr.length === 0) return false
  return claims.amr.every(m => (typeof m === 'string' ? m : (m as { method?: string })?.method) !== 'password')
}
