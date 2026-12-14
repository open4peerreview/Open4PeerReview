import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const auth = { verifyOtp: vi.fn(), exchangeCodeForSession: vi.fn(), getUser: vi.fn() }
const profile = vi.fn()
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: profile }) }) }) }),
}))

const confirm = (await import('@/app/auth/confirm/route')).GET
const callback = (await import('@/app/auth/callback/route')).GET
const go = async (route: typeof confirm, path: string) =>
  (await route(new NextRequest(`http://localhost:3000${path}`))).headers.get('location')?.replace('http://localhost:3000', '')

beforeEach(() => {
  vi.resetAllMocks()
  auth.verifyOtp.mockResolvedValue({ error: null })
  auth.exchangeCodeForSession.mockResolvedValue({ error: null })
  auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } } })
  profile.mockResolvedValue({ data: { onboarding_completed: true, roles: ['author'] } })
})

describe('/auth/confirm', () => {
  it('sends a new user to onboarding and a known one to their dashboard', async () => {
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=email')).toBe('/author')
    profile.mockResolvedValue({ data: { onboarding_completed: false, roles: [] } })
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=email')).toBe('/onboard')
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: 'email', token_hash: 't' })
  })

  it('says when a link has expired or is broken', async () => {
    auth.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired' } })
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=email')).toBe('/login?error=link_expired')
    expect(await go(confirm, '/auth/confirm?type=email')).toBe('/login?error=link_invalid')
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=sms')).toBe('/login?error=link_invalid')
  })

  it('never follows ?next= to another site', async () => {
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=email&next=%2F%5Cevil.com')).toBe('/author')
  })
})

describe('/auth/callback', () => {
  it('explains a failed exchange instead of returning to a silent login page', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { message: 'code verifier missing' } })
    expect(await go(callback, '/auth/callback?code=c')).toBe('/login?error=link_invalid')
    expect(await go(callback, '/auth/callback?error=access_denied&error_code=otp_expired')).toBe('/login?error=link_expired')
  })
})

describe('password-reset links', () => {
  it('lead to the new password, whichever template sent them', async () => {
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=recovery&next=/author')).toBe('/auth/reset-password')
    expect(await go(callback, '/auth/callback?code=c&next=%2Fauth%2Freset-password')).toBe('/auth/reset-password')
  })

  it('offer a new link when they no longer work', async () => {
    auth.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired' } })
    auth.exchangeCodeForSession.mockResolvedValue({ error: { message: 'x' } })
    expect(await go(confirm, '/auth/confirm?token_hash=t&type=recovery')).toBe('/auth/forgot-password?error=link_expired')
    expect(await go(callback, '/auth/callback?code=c&next=%2Fauth%2Freset-password')).toBe('/auth/forgot-password?error=link_invalid')
  })
})
