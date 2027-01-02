import { createClient as createSupabaseClient } from '@supabase/supabase-js'

/**
 * Can this server reach its database, with the keys it was given?
 *
 * Asks Postgres for at most one user_profile id, through the same
 * service-role client every other MCP tool uses, and throws away what comes
 * back. An answer with no error is "reachable". A missing or wrong `.env`, a
 * paused Supabase project or a dropped table all show as an error here, where
 * the front page, which reads no data, would still answer 200.
 *
 * Never throws: the reason goes to the server log, not the caller.
 */
export async function checkDatabase(): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.error('[health] NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set')
    return false
  }
  try {
    const supabase = createSupabaseClient(url, key, { auth: { persistSession: false } })
    const { error } = await supabase.from('user_profile').select('id').limit(1)
    if (error) {
      console.error('[health] database query failed:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.error('[health] database unreachable:', err)
    return false
  }
}
