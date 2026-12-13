// Reads the page a book's new link leads to, the way the submission form does (app/api/snapshot).
import type { SupabaseClient } from '@supabase/supabase-js'
import { detectPlatform, detectPlatformFromHtml, isTorusUrl, isValidOerUrl, platformLabel } from '@/lib/oer-platform'
import { fetchAndSnapshot } from '@/lib/snapshot-utils'

/** What reviewers are shown: a stored snapshot, or for OLI Torus the live course, which has none. */
export interface Page { platform: string; fingerprint: string | null }

/** The page, or null when the link is not public or cannot be read. */
export async function readPage(supabase: SupabaseClient, url: string): Promise<Page | null> {
  if (!isValidOerUrl(url)) return null
  if (isTorusUrl(url)) return { platform: 'OLI Torus', fingerprint: null }
  const page = await fetchAndSnapshot(supabase, url)
  if ('error' in page) return null
  const known = detectPlatform(url)
  const { data: { user } } = await supabase.auth.getUser()
  const { data: submitter } = await supabase.from('users').select('institution').eq('id', user?.id ?? '').maybeSingle()
  return {
    platform: platformLabel(known !== 'Other' ? known : (detectPlatformFromHtml(page.html) ?? 'Other'), submitter?.institution),
    fingerprint: page.fingerprint,
  }
}
