// lib/dev-login.ts
// One-click "sign in as" for local development (GET /dev/login?as=<role>).
//
// Only ever enabled when BOTH hold, checked on the server:
//   - NODE_ENV is 'development' (i.e. `next dev`, never a build/Vercel deploy)
//   - NEXT_PUBLIC_SUPABASE_URL points at a local host (the `supabase start` stack)
// so it can never sign anyone in against the hosted project, which holds real data.
//
// The accounts are the @example.test users created by supabase/seed.sql.

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { DEV_LOGIN_ACCOUNTS, type DevLoginRole } from './dev-login-accounts'

export { DEV_LOGIN_ACCOUNTS, type DevLoginRole }

export function isDevLoginRole(value: string | null | undefined): value is DevLoginRole {
  return !!value && Object.prototype.hasOwnProperty.call(DEV_LOGIN_ACCOUNTS, value)
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** True only for an http(s) URL whose hostname is exactly a loopback host. */
export function isLocalSupabaseUrl(url: string | undefined | null): boolean {
  if (!url) return false
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  return LOCAL_HOSTNAMES.has(parsed.hostname)
}

type DevLoginEnv = {
  NODE_ENV?: string
  NEXT_PUBLIC_SUPABASE_URL?: string
  VERCEL?: string
}

/** The hard guard for both the /dev/login route and the buttons on /login. */
export function isDevLoginEnabled(env: DevLoginEnv = process.env): boolean {
  return (
    env.NODE_ENV === 'development' &&
    !env.VERCEL &&
    isLocalSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL)
  )
}

/** Pulls the shared test-account password out of the seed's crypt('…', …) call. */
export function parseSeedPassword(seedSql: string): string | null {
  const match = seedSql.match(/crypt\('([^']+)'\s*,\s*gen_salt\(/)
  return match ? match[1] : null
}

/**
 * DEV_SEED_PASSWORD if set (non-secret, for a seed that changes it),
 * otherwise whatever supabase/seed.sql hashes for the test accounts.
 */
export async function getDevSeedPassword(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (env.DEV_SEED_PASSWORD) return env.DEV_SEED_PASSWORD
  try {
    const seed = await readFile(path.join(process.cwd(), 'supabase', 'seed.sql'), 'utf8')
    return parseSeedPassword(seed)
  } catch {
    return null
  }
}

/** Same-origin relative path only, as on /login and in proxy.ts. */
export function safeNextPath(raw: string | null): string | null {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : null
}
