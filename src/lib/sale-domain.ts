/**
 * The two halves of the sale, as Sale Fairy had them: Plants, and
 * Household & gear. A listing is a plant when Aisling filed it as plant
 * matter for biosecurity, when it carries plant care, or when its category is
 * Plants. Everything else is household & gear.
 */
export type SaleDomain = 'plants' | 'household'

export const SALE_DOMAINS: SaleDomain[] = ['plants', 'household']

type DomainInput = {
  item_assessment: {
    biosecurity_category?: string | null
    care?: unknown
    category?: string | null
  } | null
}

export function listingDomain(listing: DomainInput): SaleDomain {
  const item = listing.item_assessment
  if (!item) return 'household'
  if (item.biosecurity_category === 'plant_matter') return 'plants'
  if (item.care !== null && item.care !== undefined) return 'plants'
  if (item.category?.trim().toLowerCase() === 'plants') return 'plants'
  return 'household'
}

export function countByDomain(listings: DomainInput[]): Record<SaleDomain, number> {
  const counts: Record<SaleDomain, number> = { plants: 0, household: 0 }
  for (const l of listings) counts[listingDomain(l)]++
  return counts
}

/**
 * The tab to show. Null when there is nothing to choose between: the tabs
 * appear only when both halves have listings. An unknown or empty `?domain=`
 * opens Plants, as Sale Fairy did.
 */
export function activeDomain(
  requested: string | null,
  counts: Record<SaleDomain, number>,
): SaleDomain | null {
  if (counts.plants === 0 || counts.household === 0) return null
  return requested === 'household' ? 'household' : 'plants'
}
