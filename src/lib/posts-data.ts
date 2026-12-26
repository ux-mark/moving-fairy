import { getListingsForPosts, getSettings, type PostListing } from '@/mcp'
import { ownerCopy } from '@/lib/copy/owner'
import { listingDomain } from './sale-domain'
import {
  renderCraigslist,
  renderMarketplace,
  type CraigslistPost,
  type MarketplacePost,
  type PostItem,
} from './posts'

const FALLBACK_TIERS = [
  { min: 3, max: 4, percent: 10 },
  { min: 5, max: 30, percent: 20 },
  { min: 31, max: null, percent: 30 },
]

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function toPostItem(l: PostListing): PostItem {
  const item = l.item_assessment
  const condition = l.condition ? ownerCopy.selling.conditionLabels[l.condition] : null
  return {
    listingId: l.id,
    number: l.post_number ?? null,
    name: item?.item_name ?? 'Untitled item',
    price: num(l.asking_price),
    previousPrice: num(l.previous_price),
    currency: l.currency || 'USD',
    domain: listingDomain(l),
    category: item?.category ?? null,
    brand: l.brand,
    modelName: l.model_name,
    condition,
    dimensions: l.dimensions,
    included: l.included,
    details: l.details,
    image: item?.images?.[0] ?? item?.image_url ?? null,
  }
}

export type SellerPosts = {
  craigslist: CraigslistPost[]
  marketplace: MarketplacePost
  itemCount: number
}

/** Every post for this seller, built from their published listings now. */
export async function buildPostsForProfile(userProfileId: string): Promise<SellerPosts> {
  const [listings, settings] = await Promise.all([
    getListingsForPosts(userProfileId),
    getSettings(userProfileId),
  ])
  const items = listings.map(toPostItem)
  const postSettings = {
    pickup: settings.pickup_location_copy,
    discountTiers: settings.discount_tiers?.length ? settings.discount_tiers : FALLBACK_TIERS,
  }
  return {
    craigslist: renderCraigslist(items, postSettings),
    marketplace: renderMarketplace(items, postSettings),
    itemCount: items.length,
  }
}
