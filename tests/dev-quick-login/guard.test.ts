import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isDevLoginEnabled,
  isDevLoginRole,
  isLocalSupabaseUrl,
  parseSeedPassword,
  safeNextPath,
} from '@/lib/dev-login'

const LOCAL = 'http://127.0.0.1:54321'
const HOSTED = 'https://abcdefghijklmnop.supabase.co'

describe('dev quick-login guard', () => {
  it('is enabled only in development against a local Supabase URL', () => {
    expect(isDevLoginEnabled({ NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: LOCAL })).toBe(true)
    expect(isDevLoginEnabled({ NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321' })).toBe(true)
  })

  it('is blocked when not in development', () => {
    for (const NODE_ENV of ['production', 'test', '', undefined]) {
      expect(isDevLoginEnabled({ NODE_ENV, NEXT_PUBLIC_SUPABASE_URL: LOCAL })).toBe(false)
    }
  })

  it('is blocked when the Supabase URL is not local', () => {
    for (const url of [HOSTED, undefined, '', 'not a url']) {
      expect(isDevLoginEnabled({ NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: url })).toBe(false)
    }
  })

  it('is blocked on Vercel even in development', () => {
    expect(isDevLoginEnabled({ NODE_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: LOCAL, VERCEL: '1' })).toBe(false)
  })

  describe('reading process.env by default', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('follows the real environment', () => {
      vi.stubEnv('NODE_ENV', 'development')
      vi.stubEnv('VERCEL', '')
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', HOSTED)
      expect(isDevLoginEnabled()).toBe(false)
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', LOCAL)
      expect(isDevLoginEnabled()).toBe(true)
      vi.stubEnv('NODE_ENV', 'production')
      expect(isDevLoginEnabled()).toBe(false)
    })
  })
})

describe('isLocalSupabaseUrl', () => {
  it('accepts loopback hosts only', () => {
    expect(isLocalSupabaseUrl('http://localhost:54321')).toBe(true)
    expect(isLocalSupabaseUrl('http://127.0.0.1:54321')).toBe(true)
    expect(isLocalSupabaseUrl('http://[::1]:54321')).toBe(true)
  })

  it('rejects hosts that merely contain a local-looking string', () => {
    expect(isLocalSupabaseUrl(HOSTED)).toBe(false)
    expect(isLocalSupabaseUrl('https://localhost.evil.com')).toBe(false)
    expect(isLocalSupabaseUrl('https://127.0.0.1.nip.io')).toBe(false)
    expect(isLocalSupabaseUrl('https://example.com/?h=localhost')).toBe(false)
    expect(isLocalSupabaseUrl('http://user@localhost.example.com')).toBe(false)
    expect(isLocalSupabaseUrl('file://localhost/etc')).toBe(false)
  })
})

describe('helpers', () => {
  it('reads the shared password from the committed seed', () => {
    const seed = readFileSync(path.join(__dirname, '../../supabase/seed.sql'), 'utf8')
    expect(parseSeedPassword(seed)).toBeTruthy()
    expect(parseSeedPassword('select 1;')).toBeNull()
  })

  it('accepts only the seeded roles', () => {
    expect(isDevLoginRole('coordinator')).toBe(true)
    expect(isDevLoginRole('toString')).toBe(false)
    expect(isDevLoginRole(null)).toBe(false)
  })

  it('keeps next on the same origin', () => {
    expect(safeNextPath('/review?document=1')).toBe('/review?document=1')
    expect(safeNextPath('//evil.com')).toBeNull()
    expect(safeNextPath('https://evil.com')).toBeNull()
  })
})
