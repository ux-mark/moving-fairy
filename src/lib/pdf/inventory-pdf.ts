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

export type InventoryPdfInput = {
  boxes: InventoryBox[]
}

// US Letter in points.
const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const MARGIN = 54 // 0.75in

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

function addInventoryPages(doc: PDFKit.PDFDocument, boxes: InventoryBox[]) {
  const maxY = PAGE_HEIGHT - MARGIN
  const textWidth = PAGE_WIDTH - MARGIN * 2

  for (const box of boxes) {
    doc.addPage()
    doc.font('Helvetica-Bold').fontSize(28).fillColor('#000')
    doc.text(box.label, MARGIN, MARGIN, { width: textWidth })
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
        doc.text(`${box.label} — continued`, MARGIN, MARGIN, { width: textWidth })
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
  const cellWidth = (PAGE_WIDTH - gridMargin * 2) / LABELS_PER_ROW
  const cellHeight = (PAGE_HEIGHT - gridMargin * 2) / LABEL_ROWS_PER_PAGE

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

    doc.font('Helvetica-Bold').fontSize(44).fillColor('#000')
    const codeHeight = doc.heightOfString(box.label, { width: innerWidth })
    doc.font('Helvetica').fontSize(22)
    const roomHeight = doc.heightOfString(box.room_name, { width: innerWidth })
    const blockHeight = codeHeight + 6 + roomHeight
    const startY = y + Math.max(pad, (cellHeight - blockHeight) / 2)

    doc.font('Helvetica-Bold').fontSize(44).fillColor('#000')
    doc.text(box.label, x + pad, startY, { width: innerWidth, align: 'center' })
    doc.font('Helvetica').fontSize(22).fillColor('#333')
    doc.text(box.room_name, x + pad, startY + codeHeight + 6, {
      width: innerWidth,
      align: 'center',
    })
  })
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
      compress: opts.compress ?? true,
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    })

    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const boxes = sortedByLabel(input.boxes)
    addInventoryPages(doc, boxes.filter((b) => b.items.length > 0))
    addLabelPages(doc, boxes)

    doc.end()
  })
}
