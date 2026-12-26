import { describe, expect, it } from 'vitest'
import { nextPreviousPrice, shownPreviousPrice } from './price-drop'

describe('nextPreviousPrice', () => {
  it('remembers the old price on a first drop', () => {
    expect(nextPreviousPrice(50, null, 40)).toBe(50)
  })

  it('keeps the highest earlier price across a run of drops', () => {
    expect(nextPreviousPrice(45, 50, 40)).toBe(50)
  })

  it('forgets it when the price is raised', () => {
    expect(nextPreviousPrice(40, 50, 45)).toBeNull()
    expect(nextPreviousPrice(40, 50, 50)).toBeNull()
  })

  it('keeps it when the same price is saved again', () => {
    expect(nextPreviousPrice(40, 50, 40)).toBe(50)
  })

  it('forgets it when the price is cleared, or there was none before', () => {
    expect(nextPreviousPrice(40, 50, null)).toBeNull()
    expect(nextPreviousPrice(null, null, 40)).toBeNull()
  })
})

describe('shownPreviousPrice', () => {
  it('shows a higher earlier price', () => {
    expect(shownPreviousPrice(40, 50)).toBe(50)
  })

  it('shows nothing when there is no real drop', () => {
    expect(shownPreviousPrice(40, null)).toBeNull()
    expect(shownPreviousPrice(50, 40)).toBeNull()
    expect(shownPreviousPrice(0, 50)).toBeNull()
    expect(shownPreviousPrice(null, 50)).toBeNull()
  })
})
