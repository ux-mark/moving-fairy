import { NextResponse } from 'next/server'
import { checkDatabase } from '@/mcp'

// Health check for a deployed copy: 200 when this server can reach its
// database, 503 when it cannot. The live area's `check` step in
// `.fairy-release.json` asks this after every promotion. It is public, so it
// says only ok or not; the reason goes to the server log.
export const dynamic = 'force-dynamic'

export async function GET() {
  const ok = await checkDatabase()
  return NextResponse.json(
    { ok },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
  )
}
