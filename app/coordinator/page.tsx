import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { CoordinatorDashboard } from './components/CoordinatorDashboard'

type SearchParams = Record<string, string | string[] | undefined>

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default async function CoordinatorPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('display_name, roles, role, onboarding_completed')
    .eq('id', user.id)
    .single()

  if (!profile?.onboarding_completed) redirect('/onboard')

  const roles: string[] = profile.roles ?? []
  if (!roles.includes('coordinator') && profile.role !== 'admin') redirect('/author')

  const params = await searchParams
  return (
    <CoordinatorDashboard
      tab={first(params.tab)}
      book={first(params.book)}
      college={first(params.college)}
    />
  )
}
