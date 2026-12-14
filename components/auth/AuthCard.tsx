import type { ReactNode } from 'react'
import { Card } from '@/components/ui/Card'

/** The two-panel card shared by the login, forgot-password and reset-password pages. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex flex-1 min-h-0 overflow-y-auto items-center justify-center bg-surface">
      <Card variant="elevated" className="flex w-full max-w-4xl overflow-hidden">
        <div className="flex flex-col items-center justify-center gap-5 bg-surface-warm p-8 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="w-20 h-20" />
          <h2 className="font-heading text-heading-sm font-semibold text-text-primary text-center">
            Welcome to Open4PeerReview
          </h2>
          <p className="font-body text-body-md text-text-muted text-center">
            OER thrive when experts collaborate. Open4PeerReview brings together scholarly collaborators to ensure OER meets the highest standards of quality.
          </p>
        </div>
        <div className="p-8 flex-1 flex flex-col gap-6">
          <h1 className="text-heading-sm font-semibold font-heading text-text-primary">{title}</h1>
          {children}
        </div>
      </Card>
    </main>
  )
}
