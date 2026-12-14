'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { newPasswordErrors, type NewPasswordErrors } from '@/lib/auth/password'
import { AuthCard } from '@/components/auth/AuthCard'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

/** Sets the new password, signs out every other session and goes to `home`. */
export function ResetPasswordForm({ email, home }: { email: string; home: string }) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<NewPasswordErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const found = newPasswordErrors(password, confirm)
    setErrors(found)
    setServerError(null)
    if (found.password || found.confirm) return

    setLoading(true)
    const supabase = createClient()
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setServerError(error.message.endsWith('.') ? error.message : `${error.message}.`)
      setLoading(false)
      return
    }
    // Whoever knew the old password should not stay signed in elsewhere.
    await supabase.auth.signOut({ scope: 'others' })
    router.push(home)
    router.refresh()
  }

  return (
    <AuthCard title="Choose a new password">
      <p className="font-body text-body-md text-text-secondary">For {email}. You&rsquo;ll be signed out on your other devices.</p>
      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        {/* Lets password managers save the new password under the right account. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <Input
          type="password"
          label="New password"
          autoComplete="new-password"
          helperText="At least 8 characters"
          value={password}
          onChange={e => { setPassword(e.target.value); setErrors({}); setServerError(null) }}
          error={errors.password}
          disabled={loading}
        />
        <Input
          type="password"
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={e => { setConfirm(e.target.value); setErrors({}) }}
          error={errors.confirm}
          disabled={loading}
        />
        <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>Save new password</Button>
        {serverError && <Alert variant="error" message={serverError} />}
      </form>
    </AuthCard>
  )
}
