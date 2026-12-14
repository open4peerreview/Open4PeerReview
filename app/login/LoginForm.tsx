'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card } from '@/components/ui/Card'
import { Alert } from '@/components/ui/Alert'
import { authLinkErrorMessage, dashboardForRoles, safeNextPath } from '@/lib/auth/redirects'
import { DEV_LOGIN_ACCOUNTS, type DevLoginRole } from '@/lib/dev-login-accounts'

export function LoginForm({ devLoginEnabled }: { devLoginEnabled: boolean }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const router = useRouter()
  const searchParams = useSearchParams()
  // /auth/confirm and /auth/callback bounce here with ?error=<code> when an
  // email link is expired, already used or malformed.
  const [error, setError] = useState<string | null>(() => authLinkErrorMessage(searchParams.get('error')))
  const supabase = createClient()

  // Only trust a same-origin relative path (e.g. from the extension's Console
  // link bouncing through /login) — never redirect to an absolute/external URL.
  const next = safeNextPath(searchParams.get('next'))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    setLoading(true)

    if (mode === 'login') {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        setError(error.message.endsWith('.') ? error.message : error.message + '.')
      } else {
        const { data: profileData } = await supabase
          .from('users')
          .select('roles')
          .eq('id', data.user.id)
          .maybeSingle()

        router.push(next ?? dashboardForRoles(profileData?.roles ?? []))
        router.refresh()
      }

    } else {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      })
      if (error) {
        setError(error.message.endsWith('.') ? error.message : error.message + '.')
      } else {
        setMessage(`We sent a confirmation link to ${email}. Open it to activate your account.`)
      }
    }

    setLoading(false)
  }

  return (
    <main className="flex flex-1 min-h-0 overflow-y-auto items-center justify-center bg-surface">
      <Card variant="elevated" className="flex w-full max-w-4xl overflow-hidden">
        <div className="flex flex-col items-center justify-center gap-5 bg-surface-warm p-8 flex-1">
          <img src="/logo.svg" alt="" className="w-20 h-20" />
          <h2 className="font-heading text-heading-sm font-semibold text-text-primary text-center">
            Welcome to Open4PeerReview
          </h2>
          <p className="font-body text-body-md text-text-muted text-center">
            OER thrive when experts collaborate. Open4PeerReview brings together scholarly collaborators to ensure OER meets the highest standards of quality.
          </p>
        </div>
        <div className="p-8 flex-1 flex flex-col gap-6">
        <h1 className="text-heading-sm font-semibold font-heading text-text-primary">
          {mode === 'login' ? 'Log In' : 'Sign Up'}
        </h1>

        <form onSubmit={handleSubmit} className="space-y-6">
          {mode === 'signup' && (
            <Input
              type="text"
              label="Display Name"
              required
              placeholder="Your name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          )}

          <Input
            type="email"
            label="Email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <Input
            type="password"
            label="Password"
            required
            placeholder="••••••••"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </Button>

          {error && <Alert variant="error" message={error} />}
          {message && <Alert variant="success" message={message} />}
        </form>

        <p className="text-center text-body-md font-body text-text-muted">
          {mode === 'login' ? "Don't have an account?" : 'Already have an account?'}{' '}
          <Button
            type="button"
            variant="text"
            onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(null) }}
          >
            {mode === 'login' ? 'Sign up' : 'Sign in'}
          </Button>
        </p>

        {devLoginEnabled && mode === 'login' && <DevSignInRow next={next} />}
        </div>
      </Card>
    </main>
  )
}

// Local-only: rendered when the server-side guard in lib/dev-login.ts passes.
function DevSignInRow({ next }: { next: string | null }) {
  const roles = Object.keys(DEV_LOGIN_ACCOUNTS) as DevLoginRole[]
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <p className="font-body text-label-md text-text-muted">Dev: sign in as…</p>
      <div className="flex flex-wrap gap-2">
        {roles.map((role) => {
          const params = new URLSearchParams({ as: role })
          if (next) params.set('next', next)
          return (
            <Button key={role} asChild variant="secondary" size="sm">
              <a href={`/dev/login?${params}`}>{DEV_LOGIN_ACCOUNTS[role].label}</a>
            </Button>
          )
        })}
      </div>
    </div>
  )
}
