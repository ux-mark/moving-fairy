/**
 * Price-drop history, carried over from Sale Fairy's admin.
 *
 * Lowering a price remembers the highest price it had before, so a run of
 * small drops still shows the original ("Was $50", now $40 after $45).
 * Raising the price, or clearing it, forgets it. Saving the same price again
 * leaves it alone, so editing another field never loses a drop.
 */
export function nextPreviousPrice(
  oldPrice: number | null,
  oldPrevious: number | null,
  newPrice: number | null,
): number | null {
  if (newPrice === null || oldPrice === null) return null
  if (newPrice < oldPrice) {
    return oldPrevious !== null ? Math.max(oldPrevious, oldPrice) : oldPrice
  }
  if (newPrice === oldPrice) return oldPrevious
  return null
}

/** The earlier price to show beside the current one, or null when there is none to show. */
export function shownPreviousPrice(
  price: number | null | undefined,
  previous: number | null | undefined,
): number | null {
  if (price === null || price === undefined || previous === null || previous === undefined) return null
  return previous > price && price > 0 ? previous : null
}
