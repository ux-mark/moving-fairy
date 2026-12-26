import type { NextRequest } from 'next/server'

import { getAuthenticatedProfile } from '@/lib/auth'
import { renderSlot } from '@/lib/marketplace-card'
import { buildPostsForProfile } from '@/lib/posts-data'

/**
 * One Facebook Marketplace photo card, as a PNG, for the signed-in seller.
 * Built from the live listings on every request, so a sold item is gone the
 * next time it is opened. `?download=1` sends it as a file.
 */
export const runtime = 'nodejs'

export async function GET(req: NextRequest, { params }: { params: Promise<{ slot: string }> }) {
  const { user, profile } = await getAuthenticatedProfile()
  if (!user || !profile) {
    return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })
  }

  const { slot: slotParam } = await params
  const slotNumber = Number(slotParam)
  const posts = await buildPostsForProfile(profile.id)
  const slots = posts.marketplace.slots
  const slot = slots.find((s) => s.slot === slotNumber)
  if (!slot) {
    return Response.json({ ok: false, error: 'No such photo' }, { status: 404 })
  }

  const png = await renderSlot(slot, slots.length)
  const headers: Record<string, string> = {
    'Content-Type': 'image/png',
    'Cache-Control': 'private, no-store',
  }
  if (req.nextUrl.searchParams.get('download')) {
    headers['Content-Disposition'] =
      `attachment; filename="marketplace-photo-${String(slotNumber).padStart(2, '0')}.png"`
  }
  return new Response(new Uint8Array(png), { headers })
}
