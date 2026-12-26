import { describe, it, expect, vi } from 'vitest'

vi.mock('@/mcp', () => ({}))

import { composeOwnerDecisionNote, ownerEditLeavesAdviceStale } from './assess-item'

const before = {
  item_name: 'Bath towels (set of 2)',
  verdict: 'DONATE',
  advice_text: 'Drop these at a charity shop before you leave.',
  processing_status: 'completed',
}

describe('ownerEditLeavesAdviceStale', () => {
  it('is true when the owner changes the verdict and leaves the advice', () => {
    expect(ownerEditLeavesAdviceStale(before, { ...before, verdict: 'SHIP' })).toBe(true)
  })

  it('is true when the owner renames the item and leaves the advice', () => {
    expect(ownerEditLeavesAdviceStale(before, { ...before, item_name: 'Binding for sewing' })).toBe(true)
  })

  it('is false when the owner rewrote the advice in the same edit', () => {
    expect(
      ownerEditLeavesAdviceStale(before, { ...before, verdict: 'SHIP', advice_text: 'Pack with the linens.' })
    ).toBe(false)
  })

  it('is false for an edit that changes neither verdict nor name', () => {
    expect(ownerEditLeavesAdviceStale(before, { ...before, item_name: 'Bath towels (set of 2) ' })).toBe(false)
  })

  it('is false while the item is still being assessed', () => {
    expect(
      ownerEditLeavesAdviceStale({ ...before, processing_status: 'processing' }, { ...before, verdict: 'SHIP' })
    ).toBe(false)
  })
})

describe('composeOwnerDecisionNote', () => {
  it('holds Aisling to the owner\'s verdict and name', () => {
    const note = composeOwnerDecisionNote('Bath towels (set of 2)', 'SHIP')
    expect(note).toContain('"Bath towels (set of 2)"')
    expect(note).toContain('your verdict MUST be SHIP')
  })
})
