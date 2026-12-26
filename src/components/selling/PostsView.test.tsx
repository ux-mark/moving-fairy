import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { renderCraigslist, renderMarketplace, type PostItem } from '@/lib/posts'
import type { SellerPosts } from '@/lib/posts-data'
import { PostsView } from './PostsView'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }))

function item(n: number, fields: Partial<PostItem>): PostItem {
  return {
    listingId: `l${n}`,
    number: n,
    name: `Item ${n}`,
    price: 20,
    previousPrice: null,
    currency: 'USD',
    domain: 'household',
    category: null,
    brand: null,
    modelName: null,
    condition: null,
    dimensions: null,
    included: null,
    details: null,
    image: `item-images/${n}.webp`,
    ...fields,
  }
}

const items = [
  item(1, { name: 'Marble Queen Pothos', domain: 'plants', category: 'Pothos', price: 40 }),
  item(2, { name: 'Neon Pothos', domain: 'plants', category: 'Pothos', price: 25 }),
  item(3, { name: 'Bafang E-Bike Battery', category: 'Electronics', price: 240 }),
]
const settings = { pickup: 'Upper West Side', discountTiers: [{ min: 3, max: null, percent: 10 }] }
const posts: SellerPosts = {
  craigslist: renderCraigslist(items, settings),
  marketplace: renderMarketplace(items, settings),
  itemCount: items.length,
}

describe('PostsView', () => {
  it('lists the Craigslist posts and copies a body', async () => {
    const user = userEvent.setup()
    render(<PostsView posts={posts} />)

    expect(screen.getByRole('heading', { name: 'Pothos × 2' })).toBeInTheDocument()
    expect(screen.getByText('Bundle of 2')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Bafang E-Bike Battery' })).toBeInTheDocument()

    const bundle = screen.getByRole('heading', { name: 'Pothos × 2' }).closest('li')!
    await user.click(within(bundle).getByRole('button', { name: /copy body/i }))
    // userEvent puts its own clipboard in place; read back what was copied.
    expect(await navigator.clipboard.readText()).toBe(posts.craigslist[0]!.body)
    expect(within(bundle).getByRole('button', { name: /copied/i })).toBeInTheDocument()
  })

  it('shows the Marketplace listing with a download for every photo', async () => {
    const user = userEvent.setup()
    render(<PostsView posts={posts} />)

    await user.click(screen.getByRole('tab', { name: /facebook marketplace/i }))

    expect(screen.getByText(posts.marketplace.title)).toBeInTheDocument()
    const photos = screen.getAllByRole('img')
    expect(photos).toHaveLength(posts.marketplace.slots.length)
    expect(photos[0]).toHaveAttribute('src', '/api/posts/marketplace/1?v=0')
    const downloads = screen.getAllByRole('link', { name: /download/i })
    expect(downloads[1]).toHaveAttribute('href', '/api/posts/marketplace/2?v=0&download=1')

    await user.click(screen.getAllByRole('button', { name: /^regenerate$/i })[1]!)
    expect(screen.getAllByRole('img')[1]).toHaveAttribute('src', '/api/posts/marketplace/2?v=1')
  })

  it('says what to do when nothing is published', () => {
    render(<PostsView posts={{ ...posts, craigslist: [], marketplace: renderMarketplace([], settings), itemCount: 0 }} />)
    expect(screen.getByText('No published listings yet')).toBeInTheDocument()
  })

  it('says so when the listings could not be loaded', () => {
    render(<PostsView posts={null} />)
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't build your posts")
  })
})
