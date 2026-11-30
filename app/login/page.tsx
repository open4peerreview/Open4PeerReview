// Login page. A server component so the dev sign-in guard runs on the server;
// the form itself is the client component in LoginForm.tsx.
import { Suspense } from 'react'
import { isDevLoginEnabled } from '@/lib/dev-login'
import { LoginForm } from './LoginForm'

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm devLoginEnabled={isDevLoginEnabled()} />
    </Suspense>
  )
}
