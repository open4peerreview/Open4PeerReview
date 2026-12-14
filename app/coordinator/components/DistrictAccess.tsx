'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import type { AccessGrant, ApiError, DistrictOverview, Institution, Notice, Result } from '@/lib/coordinator/types'
import { Banner } from '@/components/ui/Banner'
import { Button } from '@/components/ui/Button'
import { ConfirmationDialog } from '@/components/ui/ConfirmationDialog'
import { DataTable } from '@/components/ui/DataTable'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { formatDate } from './coordinatorFormat'
import { grantAccess, revokeAccess } from '../contract-actions'

export interface DistrictAccessProps {
  overview: Result<DistrictOverview>
  /** The signed-in person, who cannot remove their own access. */
  meId: string
}

/** One access record with where it applies; college null = the whole district. */
interface Row { grant: AccessGrant; college: Institution | null }

const WHOLE_DISTRICT = 'district'
const LOST: ApiError = { code: 'CONFLICT', message: 'This may not have been saved. Reload to check.' }

/**
 * ST-21: who can manage which college. The contract decides: it refuses an email
 * without an account, a second identical access, removing your own access and
 * removing the last district account; its messages are shown as they come.
 */
export function DistrictAccess({ overview: initial, meId }: DistrictAccessProps) {
  const router = useRouter()
  const [overview, setOverview] = useState(initial)
  // A refresh brings a newer list, which replaces this one.
  const [received, setReceived] = useState(initial)
  if (received !== initial) {
    setReceived(initial)
    setOverview(initial)
  }

  const [email, setEmail] = useState('')
  const [scope, setScope] = useState('')
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState<'grant' | string | null>(null)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [answer, setAnswer] = useState<{ success?: string; error?: string; unsure?: boolean; notices: Notice[] } | null>(null)

  if (!overview.ok) {
    return <Banner tone="error" title="Access could not be loaded">{overview.error.message}</Banner>
  }
  const { district, colleges, admins } = overview.data
  const rows: Row[] = [
    ...admins.map(grant => ({ grant, college: null })),
    ...colleges.flatMap(c => c.coordinators.map(grant => ({ grant, college: c.institution }))),
  ]
  const placeOf = (college: Institution | null) => college?.name ?? `all of ${district.name}`

  const run = async (write: () => Promise<Result<DistrictOverview>>) => {
    try {
      const result = await write()
      if (result.ok) {
        setOverview(result)
        router.refresh()
      }
      return result
    } catch {
      return { ok: false as const, error: LOST }
    } finally {
      setBusy(null)
    }
  }

  const add = async (e: FormEvent) => {
    e.preventDefault()
    setAnswer(null)
    const who = email.trim()
    if (!who) return setFormError({ code: 'VALIDATION', message: 'Enter an email.', field: 'email' })
    if (!scope) return setFormError({ code: 'VALIDATION', message: 'Choose a college or the whole district.', field: 'institutionId' })
    setFormError(null)
    setBusy('grant')
    const college = colleges.find(c => c.institution.id === scope)?.institution ?? null
    const result = await run(() => grantAccess({ email: who, institutionId: scope === WHOLE_DISTRICT ? null : scope }))
    if (!result.ok) return setFormError(result.error)
    setEmail('')
    setScope('')
    setAnswer({ success: `${who} can now manage ${placeOf(college)}.`, notices: result.notices })
  }

  const remove = async ({ grant, college }: Row) => {
    setRemoving(null)
    setAnswer(null)
    setBusy(grant.grantId)
    const result = await run(() => revokeAccess(grant.grantId))
    setAnswer(result.ok
      ? { success: `${grant.person.name} can no longer manage ${placeOf(college)}.`, notices: result.notices }
      : { error: result.error.message, unsure: result.error === LOST, notices: [] })
  }

  const fieldError = (field: string) => (formError?.field === field ? formError.message : undefined)
  const otherError = formError && !['email', 'institutionId'].includes(formError.field ?? '') ? formError : null

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="give-access">
        <h2 id="give-access" className="font-heading text-title-lg text-text-primary">Give access</h2>
        <p className="mt-1 mb-4 text-body-sm text-text-secondary">
          The person needs an account first. Access starts at once.
        </p>
        <form onSubmit={e => { void add(e) }} noValidate className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={e => { setEmail(e.target.value); setFormError(null) }}
            error={fieldError('email')}
            disabled={busy !== null}
          />
          <Select
            label="Can manage"
            value={scope}
            onChange={e => { setScope(e.target.value); setFormError(null) }}
            error={fieldError('institutionId')}
            disabled={busy !== null}
          >
            <option value="">Choose…</option>
            {colleges.map(c => <option key={c.institution.id} value={c.institution.id}>{c.institution.name}</option>)}
            <option value={WHOLE_DISTRICT}>The whole district ({district.name})</option>
          </Select>
          <Button type="submit" loading={busy === 'grant'} disabled={busy !== null} className="sm:mt-6">Give access</Button>
        </form>
        {otherError && <Banner tone="error" className="mt-4">{otherError.message}</Banner>}
      </section>

      <section aria-labelledby="who-has-access">
        <h2 id="who-has-access" className="mb-4 font-heading text-title-lg text-text-primary">Who has access</h2>
        {answer?.success && <Banner tone="success" className="mb-4" onDismiss={() => setAnswer(null)}>{answer.success}</Banner>}
        {answer?.error && <Banner tone="error" className="mb-4" title={answer.unsure ? 'Access may not have been removed' : 'Access was not removed'} onDismiss={() => setAnswer(null)}>{answer.error}</Banner>}
        {answer?.notices.map(n => <Banner key={n.code + n.message} tone="warning" className="mb-4">{n.message}</Banner>)}
        <DataTable
          caption={`People with access in ${district.name}`}
          rows={rows}
          rowKey={r => r.grant.grantId}
          empty="Nobody has access yet."
          columns={[
            { id: 'who', header: 'Person', cell: r => <><p className="font-semibold">{r.grant.person.name}</p><p className="text-text-muted">{r.grant.person.email}</p></> },
            { id: 'scope', header: 'Can manage', cell: r => r.college?.name ?? 'The whole district' },
            { id: 'since', header: 'Since', cell: r => <><p>{formatDate(r.grant.grantedAt)}</p><p className="text-text-muted">{r.grant.grantedByName ? `by ${r.grant.grantedByName}` : 'set up by the project team'}</p></> },
            {
              id: 'remove',
              header: <span className="sr-only">Remove</span>,
              align: 'right',
              cell: r => r.grant.person.id === meId
                ? <span className="text-text-muted">You</span>
                : (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Remove ${r.grant.person.name} from ${placeOf(r.college)}`}
                    loading={busy === r.grant.grantId}
                    disabled={busy !== null}
                    onClick={() => setRemoving(r)}
                  >
                    Remove
                  </Button>
                ),
            },
          ]}
        />
      </section>

      <ConfirmationDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove access?"
        message={removing ? `${removing.grant.person.name} can no longer manage ${placeOf(removing.college)}, from now on. What they did stays in the history.` : ''}
        confirmLabel="Keep access"
        discardLabel="Remove"
        onConfirm={() => setRemoving(null)}
        onDiscard={() => { if (removing) void remove(removing) }}
      />
    </div>
  )
}

export default DistrictAccess
