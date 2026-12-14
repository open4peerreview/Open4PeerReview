// GET /dev/login?as=<reviewer|author|coordinator|admin>[&next=/path]
// Local-development-only shortcut: signs in as a seeded @example.test account
// and redirects to its dashboard. 404s unless isDevLoginEnabled() — see
// lib/dev-login.ts for the guard.

import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  DEV_LOGIN_ACCOUNTS,
  getDevSeedPassword,
  isDevLoginEnabled,
  isDevLoginRole,
} from '@/lib/dev-login'
import { safeNextPath } from '@/lib/auth/redirects'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  if (!isDevLoginEnabled()) {
    return new NextResponse('Not Found', { status: 404 })
  }

  const role = request.nextUrl.searchParams.get('as')
  if (!isDevLoginRole(role)) {
    return new NextResponse(
      `Unknown account. Use ?as=${Object.keys(DEV_LOGIN_ACCOUNTS).join('|')}`,
      { status: 400 },
    )
  }

  const password = await getDevSeedPassword()
  if (!password) {
    return new NextResponse(
      'No seed password found. Set DEV_SEED_PASSWORD or check supabase/seed.sql.',
      { status: 500 },
    )
  }

  const account = DEV_LOGIN_ACCOUNTS[role]
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email: account.email, password })
  if (error) {
    return new NextResponse(
      `Sign-in as ${account.email} failed: ${error.message}\n` +
        'Is the local stack running and seeded? Try `npx supabase start` / `npx supabase db reset`.',
      { status: 500 },
    )
  }

  const next = safeNextPath(request.nextUrl.searchParams.get('next'))
  return NextResponse.redirect(new URL(next ?? account.destination, request.url))
}
