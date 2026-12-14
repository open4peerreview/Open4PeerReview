// Where a password-reset link leads, already signed in by /auth/confirm or
// /auth/callback.
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { signedInByLink } from '@/lib/auth/password'
import { dashboardForRoles } from '@/lib/auth/redirects'
import { AuthCard } from '@/components/auth/AuthCard'
import { Button } from '@/components/ui/Button'
import { ResetPasswordForm } from './ResetPasswordForm'

export const dynamic = 'force-dynamic'

export default async function ResetPasswordPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return (
      <AuthCard title="This link no longer works">
        <p className="font-body text-body-md text-text-secondary">
          The reset link has expired or was already used. Your password has not changed.
        </p>
        <Button asChild variant="primary" size="lg" fullWidth>
          <Link href="/auth/forgot-password">Request a new link</Link>
        </Button>
      </AuthCard>
    )
  }

  const { data: profile } = await supabase
    .from('users')
    .select('roles, onboarding_completed')
    .eq('id', user.id)
    .maybeSingle()
  const home = profile?.onboarding_completed ? dashboardForRoles(profile.roles ?? []) : '/onboard'

  // Signed in with a password: changing it needs the current one, in Settings.
  const { data: claims } = await supabase.auth.getClaims()
  if (!signedInByLink(claims?.claims)) {
    return (
      <AuthCard title="You are already signed in">
        <p className="font-body text-body-md text-text-secondary">
          Change your password in Settings, or request a reset link if you no longer know it.
        </p>
        <Button asChild variant="primary" size="lg" fullWidth><Link href={home}>Go to your dashboard</Link></Button>
        <p className="text-center">
          <Button asChild variant="text"><Link href="/auth/forgot-password">Request a reset link</Link></Button>
        </p>
      </AuthCard>
    )
  }

  return <ResetPasswordForm email={user.email ?? ''} home={home} />
}
