// app/auth/confirm/route.ts
// Lands email links that carry a token hash (confirm sign-up, recovery, email
// change). The token is verified here, on our server, so the link works on any
// device — unlike the PKCE `?code=` flow in /auth/callback, which needs the
// code-verifier cookie from the browser that started the sign-up.
//
// The Supabase email templates must link to
//   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email
// (see supabase/templates/confirmation.html for the local copy).

import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { dashboardForRoles, safeNextPath, type AuthLinkError } from '@/lib/auth/redirects'

const OTP_TYPES: readonly EmailOtpType[] = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email']

function isEmailOtpType(value: string): value is EmailOtpType {
  return (OTP_TYPES as readonly string[]).includes(value)
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type')
  const next = safeNextPath(searchParams.get('next'))

  const loginWithError = (error: AuthLinkError) =>
    NextResponse.redirect(`${origin}/login?error=${error}`)

  if (!tokenHash || !type || !isEmailOtpType(type)) {
    return loginWithError('link_invalid')
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
  if (error) {
    return loginWithError(error.code === 'otp_expired' ? 'link_expired' : 'link_invalid')
  }

  if (next) {
    return NextResponse.redirect(`${origin}${next}`)
  }

  // Password recovery: the user is signed in now; send them where they can set
  // a new password. #22 replaces this with a dedicated /auth/reset-password page.
  if (type === 'recovery') {
    return NextResponse.redirect(`${origin}/dashboard/settings`)
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return loginWithError('link_invalid')
  }

  const { data: profile } = await supabase
    .from('users')
    .select('onboarding_completed, roles')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile?.onboarding_completed) {
    return NextResponse.redirect(`${origin}/onboard`)
  }

  return NextResponse.redirect(`${origin}${dashboardForRoles(profile.roles ?? [])}`)
}
