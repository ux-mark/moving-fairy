// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  buildInventoryPdf,
  labelPageCount,
  LABELS_PER_PAGE,
  type InventoryBox,
} from './inventory-pdf'

function makeBox(label: string, room = 'Bedroom', itemCount = 1): InventoryBox {
  return {
    label,
    room_name: room,
    items: Array.from({ length: itemCount }, (_, i) => ({
      name: `Item ${i + 1}`,
      description: i % 2 === 0 ? `Description for item ${i + 1}` : null,
    })),
  }
}

/** Count rendered pages by their object headers in the raw PDF. */
function pageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
}

/**
 * Uncompressed pdfkit content streams hex-encode text into TJ arrays, split
 * by kerning adjustments (`<6162> 10 <6364>`); join the runs before matching.
 */
function containsText(pdf: Buffer, text: string): boolean {
  const joined = pdf.toString('latin1').replace(/>\s*-?\d+(\.\d+)?\s*</g, '')
  return joined.includes(Buffer.from(text, 'ascii').toString('hex'))
}

describe('labelPageCount', () => {
  it('packs two labels per box, 8 labels per page', () => {
    expect(LABELS_PER_PAGE).toBe(8)
    expect(labelPageCount(1)).toBe(1) // 2 labels
    expect(labelPageCount(4)).toBe(1) // 8 labels — exactly one page
    expect(labelPageCount(5)).toBe(2) // 10 labels
    expect(labelPageCount(7)).toBe(2) // 14 labels
    expect(labelPageCount(8)).toBe(2) // 16 labels — exactly two pages
    expect(labelPageCount(9)).toBe(3)
  })
})

describe('buildInventoryPdf', () => {
  it('produces a valid PDF (bytes start with %PDF)', async () => {
    const pdf = await buildInventoryPdf({ boxes: [makeBox('WH01-B')] })
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(500)
  })

  it('renders one inventory page per box plus packed label pages', async () => {
    // 7 boxes, short item lists: 7 inventory pages + 14 labels → 2 label pages.
    const boxes = Array.from({ length: 7 }, (_, i) =>
      makeBox(`WH0${i + 1}-A`, 'Kitchen', 3),
    )
    const pdf = await buildInventoryPdf({ boxes })
    expect(pageCount(pdf)).toBe(7 + labelPageCount(7))
  })

  it('skips empty boxes in the inventory section but still labels them', async () => {
    // 1 packed box + 1 empty box: 1 inventory page, 4 labels → 1 label page.
    const boxes = [makeBox('WH01-B', 'Bedroom', 2), makeBox('WH02-K', 'Kitchen', 0)]
    const pdf = await buildInventoryPdf({ boxes }, { compress: false })
    expect(pageCount(pdf)).toBe(2)
    expect(containsText(pdf, 'WH02-K')).toBe(true)
  })

  it('flows long item lists onto continuation pages', async () => {
    const pdf = await buildInventoryPdf(
      { boxes: [makeBox('WH01-B', 'Bedroom', 80)] },
      { compress: false },
    )
    // 80 items cannot fit one letter page; labels add exactly one more page.
    expect(pageCount(pdf)).toBeGreaterThan(2)
    expect(containsText(pdf, 'continued')).toBe(true)
  })

  it('prints shipper details on every page (header block on inventory pages, footer on label pages)', async () => {
    const boxes = [makeBox('WH01-B', 'Bedroom', 2), makeBox('WH02-K', 'Kitchen', 3)]
    const shipper = {
      name: 'Mark Whooley',
      fromAddress: '12 Fairy Lane\nDublin',
      toAddress: '8 Harbour Rd, Auckland',
      reference: 'MV-2026-0042',
    }
    const pdf = await buildInventoryPdf({ boxes, shipper }, { compress: false })
    // 2 inventory pages + 4 labels → 1 label page; shipper details add no pages.
    expect(pageCount(pdf)).toBe(2 + labelPageCount(2))
    expect(containsText(pdf, 'Mark Whooley')).toBe(true)
    // Address newlines collapse to ", " on a single line.
    expect(containsText(pdf, 'From: 12 Fairy Lane, Dublin')).toBe(true)
    expect(containsText(pdf, 'To: 8 Harbour Rd, Auckland')).toBe(true)
    expect(containsText(pdf, 'Reference: MV-2026-0042')).toBe(true)
    // Once per page: header block on each inventory page + label-page footer.
    const joined = pdf
      .toString('latin1')
      .replace(/>\s*-?\d+(\.\d+)?\s*</g, '')
    const nameHex = Buffer.from('Mark Whooley', 'ascii').toString('hex')
    expect(joined.split(nameHex).length - 1).toBe(3)
  })

  it('skips footer lines without data and renders no footer when shipper is absent', async () => {
    const boxes = [makeBox('WH01-B')]
    const nameOnly = await buildInventoryPdf(
      { boxes, shipper: { name: 'Mark Whooley' } },
      { compress: false },
    )
    expect(containsText(nameOnly, 'Mark Whooley')).toBe(true)
    expect(containsText(nameOnly, 'From:')).toBe(false)
    expect(containsText(nameOnly, 'To:')).toBe(false)

    const noShipper = await buildInventoryPdf({ boxes }, { compress: false })
    expect(pageCount(noShipper)).toBe(2)
    expect(containsText(noShipper, 'From:')).toBe(false)

    const emptyShipper = await buildInventoryPdf(
      { boxes, shipper: { name: '  ', fromAddress: null } },
      { compress: false },
    )
    expect(pageCount(emptyShipper)).toBe(2)
  })
})

describe('biosecurity declare info', () => {
  it('marks flagged items, the box header line, and the cut-out labels', async () => {
    const box: InventoryBox = {
      label: 'WH03-G',
      room_name: 'Garden',
      items: [
        { name: 'Plant pots', description: null, biosecurity: 'declare' },
        { name: 'Seed packets', description: null, biosecurity: 'prohibited' },
        { name: 'Garden gnome', description: null },
      ],
    }
    const pdf = await buildInventoryPdf({ boxes: [box] }, { compress: false })
    // NOTE: containsText is ASCII-only — the em-dash separators can't be
    // asserted, so we match the words on either side of them.
    expect(containsText(pdf, 'Plant pots')).toBe(true)
    expect(containsText(pdf, 'Declare')).toBe(true)
    expect(containsText(pdf, 'Prohibited')).toBe(true)
    expect(containsText(pdf, 'Biosecurity: 2 items to declare')).toBe(true)
    expect(containsText(pdf, ' declare')).toBe(true)
  })

  it('manually-marked boxes get the label strip without flagged items', async () => {
    const box: InventoryBox = {
      label: 'WH04-S',
      room_name: 'Shed',
      items: [{ name: 'Tools', description: null }],
      biosecurity: true,
    }
    const pdf = await buildInventoryPdf({ boxes: [box] }, { compress: false })
    expect(containsText(pdf, 'declare at the border')).toBe(true)
    expect(containsText(pdf, 'Biosecurity')).toBe(true)
    const clean = await buildInventoryPdf(
      { boxes: [{ label: 'WH05-C', room_name: 'Closet', items: [{ name: 'Shoes' }] }] },
      { compress: false },
    )
    expect(containsText(clean, 'Biosecurity')).toBe(false)
  })
})

describe('two-column item lists', () => {
  it('switches to two columns instead of a continuation page when that fits', async () => {
    // ~40 short items overflow one single-column page but fit two columns.
    const box = makeBox('WH06-T', 'Toys', 40)
    const pdf = await buildInventoryPdf({ boxes: [box] }, { compress: false })
    expect(pageCount(pdf)).toBe(1 + labelPageCount(1))
    expect(containsText(pdf, 'continued')).toBe(false)
    expect(containsText(pdf, 'Item 40')).toBe(true)
  })

  it('still flows to continuation pages when even two columns overflow', async () => {
    const pdf = await buildInventoryPdf(
      { boxes: [makeBox('WH01-B', 'Bedroom', 150)] },
      { compress: false },
    )
    expect(pageCount(pdf)).toBeGreaterThan(2)
    expect(containsText(pdf, 'continued')).toBe(true)
    expect(containsText(pdf, 'Item 150')).toBe(true)
  })
})
