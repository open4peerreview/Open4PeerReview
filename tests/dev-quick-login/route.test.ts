import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const signInWithPassword = vi.fn()
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { signInWithPassword } }),
}))

const { GET } = await import('@/app/dev/login/route')

function get(query: string) {
  return GET(new NextRequest(`http://localhost:3000/dev/login${query}`))
}

describe('GET /dev/login', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    signInWithPassword.mockReset()
  })

  it('404s when not in development', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    expect((await get('?as=coordinator')).status).toBe(404)
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('404s against the hosted Supabase project', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('VERCEL', '')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co')
    expect((await get('?as=coordinator')).status).toBe(404)
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('signs in locally and redirects to the role dashboard', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('VERCEL', '')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    vi.stubEnv('DEV_SEED_PASSWORD', 'test-only')
    signInWithPassword.mockResolvedValue({ error: null })

    const res = await get('?as=coordinator')
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('http://localhost:3000/coordinator')
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'coordinator@example.test', password: 'test-only' })
  })

  it('rejects an unknown role', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('VERCEL', '')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
    expect((await get('?as=superuser')).status).toBe(400)
  })
})
