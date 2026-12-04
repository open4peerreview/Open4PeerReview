//Login page
'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card } from '@/components/ui/Card'
import { Alert } from '@/components/ui/Alert'
import { AUTH_LINK_ERROR_MESSAGES, dashboardForRoles, safeNextPath } from '@/lib/auth/redirects'

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}

function LoginForm() {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()

  // /auth/confirm and /auth/callback bounce here with ?error=<code> when an
  // email link is expired, already used or malformed.
  const linkError = searchParams.get('error')
  const [error, setError] = useState<string | null>(() =>
    linkError && linkError in AUTH_LINK_ERROR_MESSAGES
      ? AUTH_LINK_ERROR_MESSAGES[linkError as keyof typeof AUTH_LINK_ERROR_MESSAGES]
      : null
  )
  const [message, setMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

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
        </div>
      </Card>
    </main>
  )
}