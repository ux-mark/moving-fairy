import PDFDocument from 'pdfkit'

export type InventoryItem = {
  name: string
  description?: string | null
}

export type InventoryBox = {
  label: string
  room_name: string
  items: InventoryItem[]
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
function shipperContent(
  shipper: InventoryShipper | undefined,
): { name: string | null; lines: string[] } | null {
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
  return { name, lines }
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

    // Shipper block — critical information, directly under the header.
    // Wrapped, never truncated.
    if (shipper) {
      doc.moveDown(0.4)
      if (shipper.name) {
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#000')
        doc.text(shipper.name, MARGIN, doc.y, { width: textWidth })
      }
      doc.font('Helvetica').fontSize(9.5).fillColor('#444')
      for (const line of shipper.lines) {
        doc.text(line, MARGIN, doc.y + 1, { width: textWidth })
      }
    }
    doc.moveDown(0.6)

    for (const item of box.items) {
      const desc = item.description?.trim() || null

      doc.font('Helvetica').fontSize(12)
      const nameHeight = doc.heightOfString(item.name, { width: textWidth })
      let descHeight = 0
      if (desc) {
        doc.fontSize(9.5)
        descHeight = doc.heightOfString(desc, { width: textWidth - 12 })
      }
      const entryHeight = nameHeight + (desc ? descHeight + 2 : 0) + 8

      if (doc.y + entryHeight > maxY) {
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

      doc.font('Helvetica').fontSize(12).fillColor('#000')
      doc.text(item.name, MARGIN, doc.y, { width: textWidth })
      if (desc) {
        doc.fontSize(9.5).fillColor('#555')
        doc.text(desc, MARGIN + 12, doc.y + 2, { width: textWidth - 12 })
      }
      doc.y += 8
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

    doc.font('Helvetica-Bold').fontSize(LABEL_CODE_SIZE).fillColor('#000')
    const codeHeight = doc.heightOfString(box.label, { width: innerWidth })
    doc.font('Helvetica').fontSize(LABEL_ROOM_SIZE)
    const roomHeight = doc.heightOfString(box.room_name, { width: innerWidth })
    const blockHeight = codeHeight + 6 + roomHeight
    const startY = y + Math.max(pad, (cellHeight - blockHeight) / 2)

    doc.font('Helvetica-Bold').fontSize(LABEL_CODE_SIZE).fillColor('#000')
    doc.text(box.label, x + pad, startY, { width: innerWidth, align: 'center' })
    doc.font('Helvetica').fontSize(LABEL_ROOM_SIZE).fillColor('#333')
    doc.text(box.room_name, x + pad, startY + codeHeight + 6, {
      width: innerWidth,
      align: 'center',
    })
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
