'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { AuthCard } from '@/components/auth/AuthCard'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { RESET_PASSWORD_PATH } from '@/lib/auth/redirects'

/** Supabase refuses a second mail to the same address within a minute. */
const COOLDOWN_SECONDS = 60

/**
 * Asks for a reset link. The answer is the same whether or not the account
 * exists, so this page never tells who has one. That includes Supabase's
 * per-address rate limit, which only real accounts can hit.
 */
export function ForgotPasswordForm() {
  const badLink = useSearchParams().get('error') !== null
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (cooldown === 0) return
    const timer = setTimeout(() => setCooldown(s => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const address = email.trim()
    const { error } = await createClient().auth.resetPasswordForEmail(address, {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(RESET_PASSWORD_PATH)}`,
    })
    setLoading(false)
    if (error && error.code !== 'over_email_send_rate_limit') {
      setError('The link could not be requested. Check the address and your connection, then try again.')
      return
    }
    setSentTo(address)
    setCooldown(COOLDOWN_SECONDS)
  }

  return (
    <AuthCard title="Reset your password">
      {badLink && !sentTo && (
        <Alert variant="error" message="That reset link has expired or was already used. Request a new one below." />
      )}
      <p className="font-body text-body-md text-text-secondary">
        Enter your account&rsquo;s email and we&rsquo;ll send you a link to choose a new password.
      </p>
      <form onSubmit={handleSubmit} className="space-y-6">
        <Input
          type="email"
          label="Email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={e => setEmail(e.target.value)}
          disabled={loading}
        />
        <Button type="submit" variant="primary" size="lg" fullWidth loading={loading} disabled={cooldown > 0}>
          {cooldown > 0 ? `Send again in ${cooldown}s` : sentTo ? 'Send again' : 'Send reset link'}
        </Button>
        {error && <Alert variant="error" message={error} />}
        {sentTo && (
          <div role="status" className="space-y-1">
            <Alert variant="success" role="presentation" message={`If an account exists for ${sentTo}, a reset link is on its way.`} />
            <p className="text-body-sm text-text-muted">Nothing after a few minutes? Check your spam folder, or try again later.</p>
          </div>
        )}
      </form>
      <p className="text-center">
        <Button asChild variant="text"><Link href="/login">Back to sign in</Link></Button>
      </p>
    </AuthCard>
  )
}
