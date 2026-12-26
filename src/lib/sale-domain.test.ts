import { describe, expect, it } from 'vitest'
import { activeDomain, countByDomain, listingDomain } from './sale-domain'

const item = (fields: Record<string, unknown>) => ({ item_assessment: fields })

describe('listingDomain', () => {
  it('files plant matter, plant care and the Plants category under Plants', () => {
    expect(listingDomain(item({ biosecurity_category: 'plant_matter' }))).toBe('plants')
    expect(listingDomain(item({ care: { light: 2 } }))).toBe('plants')
    expect(listingDomain(item({ category: 'Plants' }))).toBe('plants')
  })

  it('files everything else under Household & gear', () => {
    expect(listingDomain(item({ biosecurity_category: 'wood', category: 'Furniture', care: null }))).toBe(
      'household',
    )
    expect(listingDomain({ item_assessment: null })).toBe('household')
  })
})

describe('activeDomain', () => {
  const both = countByDomain([item({ category: 'Plants' }), item({ category: 'Kitchen' })])

  it('shows no tabs unless both halves have listings', () => {
    expect(activeDomain('household', { plants: 3, household: 0 })).toBeNull()
    expect(activeDomain(null, { plants: 0, household: 2 })).toBeNull()
  })

  it('opens Plants unless Household is asked for', () => {
    expect(activeDomain(null, both)).toBe('plants')
    expect(activeDomain('nonsense', both)).toBe('plants')
    expect(activeDomain('household', both)).toBe('household')
  })
})
