import { describe, expect, it } from 'vitest'
import {
  MARKETPLACE_MAX_PHOTOS,
  priceDisplay,
  renderCraigslist,
  renderMarketplace,
  shortPrice,
  type PostItem,
  type PostSettings,
} from './posts'

let n = 0
function item(fields: Partial<PostItem>): PostItem {
  n++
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

const settings: PostSettings = {
  pickup: 'Upper West Side, NYC',
  discountTiers: [
    { min: 3, max: 4, percent: 10 },
    { min: 5, max: 30, percent: 20 },
  ],
}

describe('prices', () => {
  it('shows a drop as Sale Fairy did, and keeps photo prices short', () => {
    const dropped = { price: 40, previousPrice: 50, currency: 'USD' }
    expect(priceDisplay(dropped)).toBe('Was $50 → now $40')
    expect(shortPrice(dropped)).toBe('$40')
    expect(priceDisplay({ price: null, previousPrice: null, currency: 'USD' })).toBe('Free')
  })
})

describe('renderCraigslist', () => {
  it('gives household & gear items a post each', () => {
    const posts = renderCraigslist(
      [item({ name: 'Toolbox', brand: 'Stanley', condition: 'Good', price: 5, previousPrice: 8 })],
      settings,
    )
    expect(posts).toHaveLength(1)
    expect(posts[0]!.kind).toBe('individual')
    expect(posts[0]!.title).toBe('Toolbox — Was $8 → now $5 — pickup only')
    expect(posts[0]!.body).toContain('Stanley')
    expect(posts[0]!.body).toContain('Condition: Good.')
    expect(posts[0]!.body).toContain('Cash on pickup - Upper West Side, NYC.')
  })

  it('bundles plants by category, and gives a lone plant its own post', () => {
    const pothos = [
      item({ domain: 'plants', category: 'Pothos', price: 15 }),
      item({ domain: 'plants', category: 'Pothos', price: 50 }),
    ]
    const yucca = item({ domain: 'plants', category: 'Statement', name: 'Yucca', price: 60 })
    const posts = renderCraigslist([...pothos, yucca], settings)

    const bundle = posts.find((p) => p.kind === 'bundle')!
    expect(bundle.title).toBe('Pothos — 2 plants, $15–$50 each — pickup only')
    expect(bundle.itemNumbers).toEqual(pothos.map((p) => p.number))
    expect(bundle.body).toContain(`- #${pothos[0]!.number} — ${pothos[0]!.name}. $15`)
    expect(bundle.body).toContain('3 or more items: 10% off')
    expect(bundle.body).toContain('item numbers you want')

    const single = posts.find((p) => p.header === 'Yucca')!
    expect(single.kind).toBe('individual')
    expect(single.body).toContain('$60, including the pot.')
  })

  it('writes what buyers read in American English', () => {
    const posts = renderCraigslist(
      [item({ name: 'Grey shelf', details: 'Lovely colour, 1 m wide.' })],
      settings,
    )
    expect(posts[0]!.title).toContain('Gray shelf')
    expect(posts[0]!.body).toContain('Lovely color, 3.3 ft wide.')
  })
})

describe('renderMarketplace', () => {
  it('builds a cover, then one photo per category, plants first', () => {
    const listing = renderMarketplace(
      [
        item({ domain: 'household', category: 'Kitchen', price: 240 }),
        item({ domain: 'plants', category: 'Pothos' }),
        item({ domain: 'plants', category: 'Pothos' }),
      ],
      settings,
    )
    expect(listing.slots.map((s) => [s.slot, s.aspect, s.header])).toEqual([
      [1, '1:1', 'Moving sale'],
      [2, '4:3', 'Pothos'],
      [3, '4:3', 'Kitchen'],
    ])
    expect(listing.slots[0]!.items[0]!.price).toBe(240)
    expect(listing.title).toBe(
      'Houseplant & gear collection — 3 items, $20–$240 each (bundle discounts, all must go)',
    )
    expect(listing.body).toContain('═══ POTHOS (photo 2) ═══')
    expect(listing.body).toContain('Photos 2–3 group items by category')
  })

  it('splits a category at five and never goes past ten photos', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      item({ domain: 'plants', category: `Cat ${i % 12}` }),
    )
    const listing = renderMarketplace(many, settings)
    expect(listing.slots).toHaveLength(MARKETPLACE_MAX_PHOTOS)
    expect(listing.slots.every((s) => s.items.length <= 8)).toBe(true)
    expect(listing.slots.slice(1).every((s) => s.items.length <= 5)).toBe(true)
    // Nothing is lost: what does not fit a photo is still in the body.
    for (const it of many) expect(listing.body).toContain(`#${it.number}  — `)
    expect(listing.body).toContain('MORE ITEMS')

    const big = renderMarketplace(
      Array.from({ length: 7 }, () => item({ domain: 'plants', category: 'Pothos' })),
      settings,
    )
    expect(big.slots.map((s) => s.header)).toEqual(['Plant sale', 'Pothos (1 of 2)', 'Pothos (2 of 2)'])
  })

  it('has no photos when there is nothing to sell', () => {
    expect(renderMarketplace([], settings).slots).toEqual([])
  })
})
