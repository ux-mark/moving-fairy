import { redirect } from 'next/navigation'

import { getAuthenticatedProfile } from '@/lib/auth'
import { AppLayout } from '@/components/layout/AppLayout'
import { PostsView } from '@/components/selling/PostsView'
import { buildPostsForProfile } from '@/lib/posts-data'
import { safeMcp } from '@/lib/safe-mcp'

// Built from the live listings on every visit, so a sold item is gone.
export const dynamic = 'force-dynamic'

export default async function SellingPostsPage() {
  const { profile } = await getAuthenticatedProfile()
  if (!profile) redirect('/onboarding')

  const posts = await safeMcp(() => buildPostsForProfile(profile.id), null)

  return (
    <AppLayout>
      <PostsView posts={posts} />
    </AppLayout>
  )
}
