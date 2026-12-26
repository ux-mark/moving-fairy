/**
 * Craigslist and Facebook Marketplace posts, built from the seller's live
 * listings. Ported from Sale Fairy's `post_render.py`, with one change: Sale
 * Fairy grouped items by a hand-written layout keyed on its own item ids;
 * here the grouping comes from the data.
 *
 *   Craigslist   household & gear: one post per item. Plants: one bundle post
 *                per category; a plant alone in its category gets its own post.
 *   Marketplace  one listing. Photo 1 is a 1:1 cover of the dearest items;
 *                photos 2–10 are 4:3 grids, one per category (plants first,
 *                then household & gear, largest first), split at 5 items.
 *                Facebook takes 10 photos at most; anything that does not fit
 *                is still listed in the body.
 *
 * Only published listings appear, so a sold item drops out of every post the
 * next time it is built. Everything a buyer reads goes through `enUs`.
 *
 * The words are Sale Fairy's: they are what the owner has been posting.
 */
import type { DiscountTier } from './discount'
import { enUs } from './en-us'
import { shownPreviousPrice } from './price-drop'
import type { SaleDomain } from './sale-domain'

export type PostItem = {
  listingId: string
  /** The seller's stable item number; null only before the migration has run. */
  number: number | null
  name: string
  price: number | null
  previousPrice: number | null
  currency: string
  domain: SaleDomain
  category: string | null
  brand: string | null
  modelName: string | null
  condition: string | null
  dimensions: string | null
  included: string | null
  details: string | null
  /** Storage path or URL of the first photo. */
  image: string | null
}

export type PostSettings = {
  /** Where and how pickup works, from the seller's settings ("Upper West Side, NYC"). */
  pickup: string | null
  discountTiers: DiscountTier[]
}

export type CraigslistPost = {
  id: string
  kind: 'individual' | 'bundle'
  header: string
  title: string
  body: string
  itemNumbers: (number | null)[]
}

export type MarketplaceSlot = {
  slot: number
  header: string
  aspect: '1:1' | '4:3'
  kind: 'cover' | 'group'
  items: PostItem[]
}

export type MarketplacePost = {
  title: string
  body: string
  slots: MarketplaceSlot[]
}

export const MARKETPLACE_MAX_PHOTOS = 10
export const SLOT_MAX_ITEMS = 5
export const COVER_MAX_ITEMS = 8

export const SLOT_SIZE: Record<MarketplaceSlot['aspect'], { width: number; height: number }> = {
  '1:1': { width: 2400, height: 2400 },
  '4:3': { width: 2400, height: 1800 },
}

// ─── Prices ────────────────────────────────────────────────────────────────

/** Buyer-facing amounts are US English, like the public sale site. */
function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount)
  } catch {
    return `${currency} ${amount}`
  }
}

/** '$40', 'Free', or 'Was $50 → now $40' after a drop. */
export function priceDisplay(item: Pick<PostItem, 'price' | 'previousPrice' | 'currency'>): string {
  if (item.price === null || item.price === 0) return 'Free'
  const base = money(item.price, item.currency)
  const was = shownPreviousPrice(item.price, item.previousPrice)
  return was !== null ? `Was ${money(was, item.currency)} → now ${base}` : base
}

/** Compact price for the photo cards: no 'Was'. */
export function shortPrice(item: Pick<PostItem, 'price' | 'currency'>): string {
  if (item.price === null || item.price === 0) return 'Free'
  return money(item.price, item.currency)
}

function priceRange(items: PostItem[]): string | null {
  const prices = items.map((i) => i.price).filter((p): p is number => p !== null && p > 0)
  if (prices.length === 0) return null
  const currency = items[0]?.currency ?? 'USD'
  const lo = Math.min(...prices)
  const hi = Math.max(...prices)
  return lo === hi ? money(lo, currency) : `${money(lo, currency)}–${money(hi, currency)}`
}

function numberTag(item: PostItem): string {
  return item.number !== null ? `#${item.number}` : ''
}

// ─── Shared blocks ─────────────────────────────────────────────────────────

function discountLines(tiers: DiscountTier[], bullet: string): string[] {
  return [...tiers]
    .filter((t) => t.percent > 0)
    .sort((a, b) => a.min - b.min)
    .map((t) => `${bullet}${t.min} or more items: ${t.percent}% off`)
}

function discountBlock(tiers: DiscountTier[]): string | null {
  const lines = discountLines(tiers, '- ')
  return lines.length ? ['Bundle discount across all my listings:', ...lines].join('\n') : null
}

function pickupLine(settings: PostSettings, multi: boolean): string {
  const where = settings.pickup?.trim().replace(/[.\s]+$/, '')
  const ask = multi
    ? 'message me with the item numbers you want and a pickup time.'
    : 'message me with your preferred pickup time.'
  return where ? `Cash on pickup - ${where}. Please ${ask}` : `Cash on pickup. Please ${ask}`
}

const MOVING_LINE = 'Only selling as I am moving.'

function join(blocks: (string | null | undefined)[]): string {
  return blocks.filter((b): b is string => !!b && b.trim() !== '').join('\n\n')
}

// ─── Grouping ──────────────────────────────────────────────────────────────

function categoryOf(item: PostItem): string {
  return item.category?.trim() || (item.domain === 'plants' ? 'Plants' : 'Household & gear')
}

function byNumber(a: PostItem, b: PostItem): number {
  return (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER)
}

/** Groups in a domain, largest first, then by name; items in number order. */
function groupsOf(items: PostItem[], domain: SaleDomain): { label: string; items: PostItem[] }[] {
  const map = new Map<string, PostItem[]>()
  for (const it of items) {
    if (it.domain !== domain) continue
    const key = categoryOf(it)
    map.set(key, [...(map.get(key) ?? []), it])
  }
  return Array.from(map.entries())
    .map(([label, list]) => ({ label, items: [...list].sort(byNumber) }))
    .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label))
}

function slugify(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

// ─── Craigslist ────────────────────────────────────────────────────────────

function gearBody(item: PostItem, settings: PostSettings): string {
  const lines: string[] = []
  const sub = [item.brand, item.modelName].filter(Boolean).join(' · ')
  if (sub) lines.push(sub)
  if (item.condition) lines.push(`Condition: ${item.condition}.`)
  if (item.dimensions) lines.push(item.dimensions)
  if (item.details) lines.push(item.details)
  if (item.included) lines.push(`Included: ${item.included.replace(/\.$/, '')}.`)
  return join([lines.join('\n'), `${priceDisplay(item)}.`, MOVING_LINE, pickupLine(settings, false)])
}

function plantBody(item: PostItem, settings: PostSettings): string {
  const about = item.details?.trim() || `${item.name}. Healthy specimen, ready to go.`
  return join([
    about,
    item.dimensions,
    `${priceDisplay(item)}, including the pot.`,
    discountBlock(settings.discountTiers),
    MOVING_LINE,
    pickupLine(settings, false),
  ])
}

function plantLine(item: PostItem): string {
  const tag = numberTag(item)
  const size = item.dimensions?.trim().replace(/\.$/, '')
  return `- ${tag ? `${tag} — ` : ''}${item.name}${size ? `. ${size}` : ''}. ${priceDisplay(item)}`
}

function bundleBody(label: string, items: PostItem[], settings: PostSettings): string {
  const intro =
    `Selling my ${label.trim().toLowerCase() === 'plants' ? 'plant' : label} collection: ${items.length} plants, all healthy. ` +
    'Item numbers below match the photos in the listing.'
  return join([
    intro,
    items.map(plantLine).join('\n'),
    discountBlock(settings.discountTiers),
    MOVING_LINE,
    pickupLine(settings, true),
  ])
}

export function renderCraigslist(items: PostItem[], settings: PostSettings): CraigslistPost[] {
  const posts: CraigslistPost[] = []
  const pickupSuffix = settings.pickup?.trim() ? ' — pickup only' : ''

  for (const group of groupsOf(items, 'plants')) {
    if (group.items.length === 1) {
      const it = group.items[0]!
      posts.push({
        id: `plant-${it.listingId}`,
        kind: 'individual',
        header: it.name,
        title: enUs(`${it.name} — ${priceDisplay(it)}${pickupSuffix}`),
        body: enUs(plantBody(it, settings)),
        itemNumbers: [it.number],
      })
      continue
    }
    const range = priceRange(group.items)
    posts.push({
      id: `plants-${slugify(group.label)}`,
      kind: 'bundle',
      header: `${group.label} × ${group.items.length}`,
      title: enUs(
        `${group.label} — ${group.items.length} plants${range ? `, ${range} each` : ''}${pickupSuffix}`,
      ),
      body: enUs(bundleBody(group.label, group.items, settings)),
      itemNumbers: group.items.map((i) => i.number),
    })
  }

  const gear = items.filter((i) => i.domain === 'household').sort(byNumber)
  for (const it of gear) {
    posts.push({
      id: `item-${it.listingId}`,
      kind: 'individual',
      header: it.name,
      title: enUs(`${it.name} — ${priceDisplay(it)}${pickupSuffix}`),
      body: enUs(gearBody(it, settings)),
      itemNumbers: [it.number],
    })
  }
  return posts
}

// ─── Marketplace ───────────────────────────────────────────────────────────

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

function collectionLabel(items: PostItem[]): { title: string; cover: string; what: string } {
  const plants = items.some((i) => i.domain === 'plants')
  const gear = items.some((i) => i.domain === 'household')
  if (plants && gear) {
    return {
      title: 'Houseplant & gear collection',
      cover: 'Moving sale',
      what: 'healthy houseplants and household & gear items',
    }
  }
  if (plants) return { title: 'Houseplant collection', cover: 'Plant sale', what: 'healthy houseplants' }
  return { title: 'Household & gear', cover: 'Moving sale', what: 'household & gear items' }
}

export function renderMarketplace(items: PostItem[], settings: PostSettings): MarketplacePost {
  const label = collectionLabel(items)

  // Photos 2–10: one per category, split at five.
  const groupSlots: { header: string; items: PostItem[] }[] = []
  for (const domain of ['plants', 'household'] as const) {
    for (const g of groupsOf(items, domain)) {
      const parts = chunk(g.items, SLOT_MAX_ITEMS)
      parts.forEach((part, i) => {
        groupSlots.push({ header: parts.length > 1 ? `${g.label} (${i + 1} of ${parts.length})` : g.label, items: part })
      })
    }
  }
  const shown = groupSlots.slice(0, MARKETPLACE_MAX_PHOTOS - 1)
  const overflow = groupSlots.slice(MARKETPLACE_MAX_PHOTOS - 1).flatMap((s) => s.items)

  // Photo 1: the dearest items that have a photo.
  const cover = [...items]
    .filter((i) => i.image)
    .sort((a, b) => (b.price ?? 0) - (a.price ?? 0) || byNumber(a, b))
    .slice(0, COVER_MAX_ITEMS)

  const slots: MarketplaceSlot[] = []
  if (items.length > 0) {
    slots.push({ slot: 1, header: label.cover, aspect: '1:1', kind: 'cover', items: cover })
  }
  shown.forEach((s, i) => {
    slots.push({ slot: i + 2, header: s.header, aspect: '4:3', kind: 'group', items: s.items })
  })

  const range = priceRange(items)
  const title = `${label.title} — ${items.length} ${items.length === 1 ? 'item' : 'items'}${
    range ? `, ${range} each` : ''
  } (bundle discounts, all must go)`

  const where = settings.pickup?.trim().replace(/[.\s]+$/, '')
  const discount = discountLines(settings.discountTiers, '• ')
  const lastPhoto = slots.length
  const intro = join([
    `Moving sale — ${label.what} must find new homes. Pickup only${where ? `, ${where}` : ''}.`,
    'Every item has a number — match it to the numbers in the photos.' +
      (range ? ` Prices listed per item, ${range}.` : ''),
    discount.length ? ['BUNDLE DISCOUNTS (apply across the whole collection):', ...discount].join('\n') : null,
    lastPhoto > 1
      ? `Photo 1 is the overview. Photos 2–${lastPhoto} group items by category, with the number, name and price on each.`
      : null,
  ])

  const line = (it: PostItem) => `${numberTag(it) ? `${numberTag(it)}  — ` : ''}${it.name} — ${priceDisplay(it)}`
  const sections = slots
    .filter((s) => s.kind === 'group')
    .map((s) => [`═══ ${s.header.toUpperCase()} (photo ${s.slot}) ═══`, ...s.items.map(line)].join('\n'))
  if (overflow.length) {
    sections.push(['═══ MORE ITEMS (ask for photos) ═══', ...overflow.map(line)].join('\n'))
  }

  const pickup = ['═══ PICKUP ═══', pickupLine(settings, true), "Only selling because I'm moving and can't take them with me."].join(
    '\n',
  )

  return {
    title: enUs(title),
    body: enUs(join([intro, ...sections, pickup])),
    slots: slots.map((s) => ({ ...s, header: enUs(s.header) })),
  }
}

