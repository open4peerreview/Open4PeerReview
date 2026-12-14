'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/Alert'
import { AuthCard } from '@/components/auth/AuthCard'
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
    <AuthCard title={mode === 'login' ? 'Log In' : 'Sign Up'}>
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

        {mode === 'login' && (
          <div className="flex justify-end">
            <Button asChild variant="text" size="sm">
              <Link href="/auth/forgot-password">Forgot password?</Link>
            </Button>
          </div>
        )}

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
    </AuthCard>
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
