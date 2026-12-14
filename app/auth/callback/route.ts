// app/auth/callback/route.ts
// PKCE callback: exchanges `?code=` for a session. This only works in the
// browser that started the flow (it needs the code-verifier cookie), so email
// links no longer come here — they go to /auth/confirm. This route stays for
// same-device flows (including reset links from Supabase's default template) and
// any future OAuth provider.

import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { dashboardForRoles, failedLinkPath, RESET_PASSWORD_PATH, type AuthLinkError } from '@/lib/auth/redirects'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  // Reset links come here while a project still uses Supabase's default template.
  const isReset = searchParams.get('next') === RESET_PASSWORD_PATH

  const linkFailed = (error: AuthLinkError) =>
    NextResponse.redirect(`${origin}${failedLinkPath(error, isReset)}`)

  // Supabase redirects here with ?error=…&error_code=… when it rejected the
  // link itself (expired, already used, bad redirect).
  if (searchParams.get('error')) {
    return linkFailed(searchParams.get('error_code') === 'otp_expired' ? 'link_expired' : 'link_invalid')
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login`)
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    // Most often: the link was opened in a different browser or device, so the
    // code verifier is missing. The user needs a fresh link.
    return linkFailed('link_invalid')
  }

  if (isReset) {
    return NextResponse.redirect(`${origin}${RESET_PASSWORD_PATH}`)
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return linkFailed('link_invalid')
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
