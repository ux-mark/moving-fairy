import PDFDocument from 'pdfkit'

export type InventoryItem = {
  name: string
  description?: string | null
  /** Declare-or-higher biosecurity level; omit/null when none. */
  biosecurity?: 'declare' | 'high_risk' | 'prohibited' | null
}

export type InventoryBox = {
  label: string
  room_name: string
  items: InventoryItem[]
  /** Manual box-level biosecurity override (box.is_biosecurity). */
  biosecurity?: boolean
}

const BIOSEC_ITEM_LABELS: Record<NonNullable<InventoryItem['biosecurity']>, string> = {
  declare: 'Declare',
  high_risk: 'High risk',
  prohibited: 'Prohibited',
}
// The document is printed in black and white — emphasis comes from weight,
// never colour.
const BIOSEC_FG = '#000'

/** A box needs border attention if any item is flagged or it's manually marked. */
function boxBiosecCount(box: InventoryBox): number {
  return box.items.filter((i) => i.biosecurity).length
}

export type InventoryShipper = {
  name?: string | null
  fromAddress?: string | null
  toAddress?: string | null
  /** Reference number provided by the moving company. */
  reference?: string | null
}

export type InventoryPdfInput = {
  boxes: InventoryBox[]
  /** Optional owner details stamped in a footer on every page. */
  shipper?: InventoryShipper
}

// US Letter in points.
const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const MARGIN = 54 // 0.75in

// Shipper footer (label pages only — inventory pages carry the details in
// their header block): up to four stamped lines, kept clear of the cut grid.
const FOOTER_TOP = PAGE_HEIGHT - 58
const FOOTER_NAME_SIZE = 9
const FOOTER_ADDR_SIZE = 8.5

/** Normalised shipper content; null when nothing was provided. */
function shipperContent(shipper: InventoryShipper | undefined): {
  name: string | null
  from: string | null
  to: string | null
  ref: string | null
  /** Prefixed one-per-field lines for the label-page footer + compact rows. */
  lines: string[]
} | null {
  const name = shipper?.name?.trim() || null
  const from = shipper?.fromAddress?.trim() ? collapseAddress(shipper.fromAddress!) : null
  const to = shipper?.toAddress?.trim() ? collapseAddress(shipper.toAddress!) : null
  const ref = shipper?.reference?.trim() || null
  if (!name && !from && !to && !ref) return null
  const lines = [
    from && `From: ${from}`,
    to && `To: ${to}`,
    ref && `Reference: ${ref}`,
  ].filter((l): l is string => Boolean(l))
  return { name, from, to, ref, lines }
}

// Cut-out label grid: 2 columns × 4 rows = 8 labels per page. Each box gets
// two identical labels, so its pair always sits side by side in one row.
export const LABELS_PER_ROW = 2
export const LABEL_ROWS_PER_PAGE = 4
export const LABELS_PER_PAGE = LABELS_PER_ROW * LABEL_ROWS_PER_PAGE

/** Pages needed for the label section: two labels per box, packed 8 per page. */
export function labelPageCount(boxCount: number): number {
  return Math.ceil((boxCount * 2) / LABELS_PER_PAGE)
}

function sortedByLabel(boxes: InventoryBox[]): InventoryBox[] {
  return [...boxes].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true }),
  )
}

// Shipper card typography — generous sizes; this block must read instantly.
const CARD_NAME_SIZE = 14
const CARD_HEADING_SIZE = 11
const CARD_BODY_SIZE = 12
const CARD_HEAD_LINE = 17 // heading line height incl. gap to the value below
const CARD_PAD = 14
const CARD_COL_GAP = 28
// Black-and-white print palette: greyscale panel, black accent and headings.
const CARD_ACCENT = '#111111'
const CARD_BG = '#f2f2f2'
const CARD_HEADING_FG = '#000'
const CARD_BODY_FG = '#222'

/**
 * The consignment card: name on top, bold "From" | "To" headings side by
 * side with their addresses beneath, "Reference" underneath spanning the
 * width. Sets doc.y to the bottom of the card.
 */
function renderShipperCard(
  doc: PDFKit.PDFDocument,
  shipper: NonNullable<ReturnType<typeof shipperContent>>,
  x: number,
  top: number,
  width: number,
) {
  const innerW = width - CARD_PAD * 2
  const hasBothCols = Boolean(shipper.from && shipper.to)
  const colW = hasBothCols ? (innerW - CARD_COL_GAP) / 2 : innerW
  const toColX = x + CARD_PAD + (hasBothCols ? colW + CARD_COL_GAP : 0)

  // Measure first so the background panel is drawn at full size up front.
  let h = CARD_PAD
  if (shipper.name) {
    doc.font('Helvetica-Bold').fontSize(CARD_NAME_SIZE)
    h += doc.heightOfString(shipper.name, { width: innerW }) + 8
  }
  if (shipper.from || shipper.to) {
    doc.font('Helvetica').fontSize(CARD_BODY_SIZE)
    const fromH = shipper.from ? doc.heightOfString(shipper.from, { width: colW }) : 0
    const toH = shipper.to ? doc.heightOfString(shipper.to, { width: colW }) : 0
    h += CARD_HEAD_LINE + Math.max(fromH, toH) + (shipper.ref ? 10 : 0)
  }
  if (shipper.ref) {
    doc.font('Helvetica').fontSize(CARD_BODY_SIZE)
    h += CARD_HEAD_LINE + doc.heightOfString(shipper.ref, { width: innerW })
  }
  h += CARD_PAD

  // Panel background + brand accent bar down the left edge.
  doc.save()
  doc.roundedRect(x, top, width, h, 8).fill(CARD_BG)
  doc.roundedRect(x, top, 4, h, 2).fill(CARD_ACCENT)
  doc.restore()

  let y = top + CARD_PAD
  if (shipper.name) {
    doc.font('Helvetica-Bold').fontSize(CARD_NAME_SIZE).fillColor('#111')
    doc.text(shipper.name, x + CARD_PAD, y, { width: innerW })
    y = doc.y + 8
  }
  if (shipper.from || shipper.to) {
    doc.font('Helvetica-Bold').fontSize(CARD_HEADING_SIZE).fillColor(CARD_HEADING_FG)
    if (shipper.from) doc.text('From', x + CARD_PAD, y, { width: colW, lineBreak: false })
    if (shipper.to) doc.text('To', toColX, y, { width: colW, lineBreak: false })
    const bodyY = y + CARD_HEAD_LINE
    doc.font('Helvetica').fontSize(CARD_BODY_SIZE).fillColor(CARD_BODY_FG)
    let bottom = bodyY
    if (shipper.from) {
      doc.text(shipper.from, x + CARD_PAD, bodyY, { width: colW })
      bottom = Math.max(bottom, doc.y)
    }
    if (shipper.to) {
      doc.text(shipper.to, toColX, bodyY, { width: colW })
      bottom = Math.max(bottom, doc.y)
    }
    y = bottom + (shipper.ref ? 10 : 0)
  }
  if (shipper.ref) {
    doc.font('Helvetica-Bold').fontSize(CARD_HEADING_SIZE).fillColor(CARD_HEADING_FG)
    doc.text('Reference', x + CARD_PAD, y, { width: innerW })
    doc.font('Helvetica').fontSize(CARD_BODY_SIZE).fillColor(CARD_BODY_FG)
    doc.text(shipper.ref, x + CARD_PAD, y + CARD_HEAD_LINE, { width: innerW })
  }

  doc.fillColor('#000')
  doc.y = top + h
}

function addInventoryPages(
  doc: PDFKit.PDFDocument,
  boxes: InventoryBox[],
  shipper: ReturnType<typeof shipperContent>,
) {
  const maxY = PAGE_HEIGHT - MARGIN
  const textWidth = PAGE_WIDTH - MARGIN * 2

  const CODE_SIZE = 36
  const ROOM_SIZE = 24
  // Helvetica ascent ≈ 0.718em — offset the smaller room name down so the
  // two sit on a shared baseline.
  const BASELINE_OFFSET = (CODE_SIZE - ROOM_SIZE) * 0.718

  // Compact one-line form for continuation pages.
  const compactShipper = shipper
    ? [shipper.name, ...shipper.lines].filter(Boolean).join('   ')
    : null

  for (const box of boxes) {
    doc.addPage()
    doc.font('Helvetica-Bold').fontSize(CODE_SIZE).fillColor('#000')
    const codeWidth = doc.widthOfString(box.label)
    const headerHeight = doc.heightOfString(box.label, { width: textWidth })
    doc.text(box.label, MARGIN, MARGIN, { lineBreak: false })
    // Box name to the right of the code, baseline-aligned.
    doc.font('Helvetica').fontSize(ROOM_SIZE).fillColor('#444')
    doc.text(box.room_name, MARGIN + codeWidth + 14, MARGIN + BASELINE_OFFSET, {
      width: Math.max(40, textWidth - codeWidth - 14),
      lineBreak: false,
    })
    doc.y = MARGIN + headerHeight

    // Box-level biosecurity line — customs officers scan for this first.
    const biosecCount = boxBiosecCount(box)
    if (biosecCount > 0 || box.biosecurity) {
      doc.moveDown(0.3)
      doc.font('Helvetica-Bold').fontSize(11).fillColor(BIOSEC_FG)
      doc.text(
        biosecCount > 0
          ? `Biosecurity: ${biosecCount} item${biosecCount === 1 ? '' : 's'} to declare`
          : 'Biosecurity box — declare at the border',
        MARGIN,
        doc.y,
        { width: textWidth },
      )
      doc.fillColor('#000')
    }

    // Shipper card — critical consignment information directly under the
    // header. Soft panel + brand accent for scannability; From | To side by
    // side, reference beneath, everything wrapped, never truncated.
    if (shipper) {
      doc.moveDown(0.5)
      renderShipperCard(doc, shipper, MARGIN, doc.y, textWidth)
    }
    doc.moveDown(0.8)

    const measureItem = (item: InventoryItem, width: number): number => {
      const desc = item.description?.trim() || null
      const suffix = item.biosecurity ? ` — ${BIOSEC_ITEM_LABELS[item.biosecurity]}` : ''
      doc.font('Helvetica').fontSize(12)
      const nameH = doc.heightOfString(item.name + suffix, { width })
      let descH = 0
      if (desc) {
        doc.fontSize(9.5)
        descH = doc.heightOfString(desc, { width: width - 12 }) + 2
      }
      return nameH + descH + 8
    }

    const renderItem = (item: InventoryItem, x: number, y: number, width: number): void => {
      const desc = item.description?.trim() || null
      doc.font('Helvetica').fontSize(12).fillColor('#000')
      if (item.biosecurity) {
        doc.text(item.name, x, y, { width, continued: true })
        doc
          .font('Helvetica-Bold')
          .fillColor(BIOSEC_FG)
          .text(` — ${BIOSEC_ITEM_LABELS[item.biosecurity]}`)
        doc.fillColor('#000')
      } else {
        doc.text(item.name, x, y, { width })
      }
      if (desc) {
        doc.font('Helvetica').fontSize(9.5).fillColor('#555')
        doc.text(desc, x + 12, doc.y + 2, { width: width - 12 })
      }
    }

    const continuationHeader = (): void => {
      doc.addPage()
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#666')
      doc.text(`${box.label} ${box.room_name} — continued`, MARGIN, MARGIN, {
        width: textWidth,
      })
      if (compactShipper) {
        doc.font('Helvetica').fontSize(8.5).fillColor('#777')
        doc.text(compactShipper, MARGIN, doc.y + 2, { width: textWidth })
      }
      doc.moveDown(0.8)
    }

    // Lists that fit the first page stay single-column; lists that would
    // wrap to a continuation page switch to two columns to save paper.
    const singleColTotal = box.items.reduce(
      (sum, it) => sum + measureItem(it, textWidth),
      0,
    )
    const twoCols = doc.y + singleColTotal > maxY
    const COL_GAP = 24
    const colWidth = twoCols ? (textWidth - COL_GAP) / 2 : textWidth

    let col = 0
    let colTop = doc.y
    let y = colTop
    for (const item of box.items) {
      const h = measureItem(item, colWidth)
      // `y > colTop` guard: an entry taller than a whole column still renders
      // rather than looping forever.
      if (y + h > maxY && y > colTop) {
        if (twoCols && col === 0) {
          col = 1
          y = colTop
        } else {
          continuationHeader()
          col = 0
          colTop = doc.y
          y = colTop
        }
      }
      renderItem(item, MARGIN + col * (colWidth + COL_GAP), y, colWidth)
      y += h
    }
  }
}

function addLabelPages(doc: PDFKit.PDFDocument, boxes: InventoryBox[]) {
  // Two identical labels per box, in box order, filled row by row.
  const labels = boxes.flatMap((b) => [b, b])
  if (labels.length === 0) return

  const gridMargin = 36 // 0.5in — labels can run closer to the edge
  const gridMarginBottom = 64 // leave room for the shipper footer below the cut lines
  const cellWidth = (PAGE_WIDTH - gridMargin * 2) / LABELS_PER_ROW
  const cellHeight = (PAGE_HEIGHT - gridMargin - gridMarginBottom) / LABEL_ROWS_PER_PAGE

  labels.forEach((box, i) => {
    const slot = i % LABELS_PER_PAGE
    if (slot === 0) doc.addPage()

    const col = slot % LABELS_PER_ROW
    const row = Math.floor(slot / LABELS_PER_ROW)
    const x = gridMargin + col * cellWidth
    const y = gridMargin + row * cellHeight

    // Dashed cut guides around each cell.
    doc
      .save()
      .lineWidth(0.75)
      .strokeColor('#999')
      .dash(4, { space: 4 })
      .rect(x, y, cellWidth, cellHeight)
      .stroke()
      .undash()
      .restore()

    const pad = 14
    const innerWidth = cellWidth - pad * 2
    const LABEL_CODE_SIZE = 56
    const LABEL_ROOM_SIZE = 28
    const LABEL_BIOSEC_SIZE = 15
    const isBiosec = boxBiosecCount(box) > 0 || Boolean(box.biosecurity)

    doc.font('Helvetica-Bold').fontSize(LABEL_CODE_SIZE).fillColor('#000')
    const codeHeight = doc.heightOfString(box.label, { width: innerWidth })
    doc.font('Helvetica').fontSize(LABEL_ROOM_SIZE)
    const roomHeight = doc.heightOfString(box.room_name, { width: innerWidth })
    let biosecHeight = 0
    if (isBiosec) {
      doc.font('Helvetica-Bold').fontSize(LABEL_BIOSEC_SIZE)
      biosecHeight = doc.heightOfString('Biosecurity — declare', { width: innerWidth }) + 6
    }
    const blockHeight = codeHeight + 6 + roomHeight + biosecHeight
    const startY = y + Math.max(pad, (cellHeight - blockHeight) / 2)

    doc.font('Helvetica-Bold').fontSize(LABEL_CODE_SIZE).fillColor('#000')
    doc.text(box.label, x + pad, startY, { width: innerWidth, align: 'center' })
    doc.font('Helvetica').fontSize(LABEL_ROOM_SIZE).fillColor('#333')
    doc.text(box.room_name, x + pad, startY + codeHeight + 6, {
      width: innerWidth,
      align: 'center',
    })
    if (isBiosec) {
      doc.font('Helvetica-Bold').fontSize(LABEL_BIOSEC_SIZE).fillColor(BIOSEC_FG)
      doc.text('Biosecurity — declare', x + pad, startY + codeHeight + 6 + roomHeight + 6, {
        width: innerWidth,
        align: 'center',
      })
      doc.fillColor('#000')
    }
  })
}

/** Multiline address → single footer line. */
function collapseAddress(addr: string): string {
  return addr.replace(/\s*\r?\n+\s*/g, ', ').trim()
}

/**
 * Stamp the shipper details at the foot of the label pages (pages from
 * `fromPage` onward). Inventory pages carry the details in their header
 * block instead.
 */
function stampLabelFooters(
  doc: PDFKit.PDFDocument,
  shipper: ReturnType<typeof shipperContent>,
  fromPage: number,
) {
  if (!shipper) return
  const textWidth = PAGE_WIDTH - MARGIN * 2

  const range = doc.bufferedPageRange()
  for (let i = Math.max(range.start, fromPage); i < range.start + range.count; i++) {
    doc.switchToPage(i)
    // Footer sits inside the page's bottom margin — disable it while
    // stamping so pdfkit doesn't spawn an extra page.
    doc.page.margins.bottom = 0
    let y = FOOTER_TOP
    if (shipper.name) {
      doc.font('Helvetica-Bold').fontSize(FOOTER_NAME_SIZE).fillColor('#000')
      doc.text(shipper.name, MARGIN, y, { width: textWidth, height: 11, ellipsis: true })
      y += 12
    }
    doc.font('Helvetica').fontSize(FOOTER_ADDR_SIZE).fillColor('#777')
    for (const line of shipper.lines) {
      doc.text(line, MARGIN, y, { width: textWidth, height: 11, ellipsis: true })
      y += 11
    }
  }
}

/**
 * Build the inventory PDF: one section per packed container (code + item
 * list only), followed by a cut-out label section (two labels per box,
 * including empty boxes). Pure function over plain data — no auth, no DB.
 */
export function buildInventoryPdf(
  input: InventoryPdfInput,
  opts: { compress?: boolean } = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      autoFirstPage: false,
      bufferPages: true,
      compress: opts.compress ?? true,
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    })

    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const boxes = sortedByLabel(input.boxes)
    const shipper = shipperContent(input.shipper)
    addInventoryPages(doc, boxes.filter((b) => b.items.length > 0), shipper)
    const inventoryPageCount = doc.bufferedPageRange().count
    addLabelPages(doc, boxes)
    stampLabelFooters(doc, shipper, inventoryPageCount)

    doc.end()
  })
}
