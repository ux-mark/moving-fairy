import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import sharp from 'sharp'

import { enUs } from './en-us'
import { SLOT_SIZE, shortPrice, type MarketplaceSlot, type PostItem } from './posts'
import { buildStorageUrl } from './storage-url'

/**
 * Draws one Facebook Marketplace photo card as a PNG. Ported from Sale
 * Fairy's `fb_card_template.html` + `make_fb_images.py`, but drawn by
 * `next/og` in the app instead of a headless browser, so production needs no
 * browser.
 */

const PAD = 38
const GAP = 22
const HEADER_H = 96
const STRIP_H = 104

const C = {
  cream: '#f4ede1',
  ink: '#1a1f1b',
  green: '#1b5e20',
  pill: '#1c6feb',
  price: '#c45a00',
  muted: '#6b6f6c',
  photoBg: '#f7f1e3',
  border: '#e1d8c5',
}

/** Items per row, as Sale Fairy laid them out: short rows centred underneath. */
function rowsFor(count: number): number[] {
  const table: Record<number, number[]> = {
    0: [],
    1: [1],
    2: [2],
    3: [2, 1],
    4: [2, 2],
    5: [3, 2],
    6: [3, 3],
    7: [4, 3],
    8: [4, 4],
  }
  return table[count] ?? [4, 4]
}

let fontsPromise: Promise<{ semibold: Buffer; black: Buffer }> | null = null
function loadFonts() {
  fontsPromise ??= Promise.all([
    readFile(join(process.cwd(), 'assets/fonts/SourceSans3-Semibold.ttf')),
    readFile(join(process.cwd(), 'assets/fonts/SourceSans3-Black.ttf')),
  ]).then(([semibold, black]) => ({ semibold, black }))
  return fontsPromise
}

/**
 * Photos are stored as WebP, which the renderer cannot read: fetch each one
 * and hand it over as a JPEG sized for its cell.
 */
async function photoDataUri(path: string | null, width: number, height: number): Promise<string | null> {
  if (!path) return null
  try {
    const res = await fetch(buildStorageUrl(path))
    if (!res.ok) return null
    const jpeg = await sharp(Buffer.from(await res.arrayBuffer()))
      .rotate()
      .resize({ width: Math.round(width), height: Math.round(height), fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer()
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`
  } catch {
    return null
  }
}

function Cell({ item, photo, width, height }: { item: PostItem; photo: string | null; width: number; height: number }) {
  const photoH = height - STRIP_H
  const name = enUs(item.name)
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width,
        height,
        background: '#fff',
        borderRadius: 14,
        border: `1px solid ${C.border}`,
        overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', position: 'relative', width, height: photoH, background: C.photoBg }}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- drawn by next/og, not the browser
          <img src={photo} alt="" width={width} height={photoH} style={{ objectFit: 'contain' }} />
        ) : null}
        {item.number !== null ? (
          <div
            style={{
              display: 'flex',
              position: 'absolute',
              top: 14,
              left: 14,
              background: C.pill,
              color: '#fff',
              fontWeight: 900,
              fontSize: 44,
              lineHeight: 1,
              padding: '10px 18px',
              borderRadius: 14,
            }}
          >
            {`#${item.number}`}
          </div>
        ) : null}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: STRIP_H,
          padding: '0 20px',
          borderTop: '1px solid #ece6d6',
        }}
      >
        <div
          style={{
            display: 'flex',
            flex: 1,
            // Roughly half an em per character; shrink a long name rather than let it
            // crowd the price.
            fontSize: name.length * 15 > width - 220 ? 24 : 30,
            fontWeight: 600,
            lineHeight: 1.1,
            color: C.ink,
            paddingRight: 14,
          }}
        >
          {name}
        </div>
        <div style={{ display: 'flex', fontSize: 42, fontWeight: 900, color: C.price }}>{shortPrice(item)}</div>
      </div>
    </div>
  )
}

export async function renderSlot(slot: MarketplaceSlot, total: number): Promise<Buffer> {
  const { width, height } = SLOT_SIZE[slot.aspect]
  const rows = rowsFor(slot.items.length)
  const perRow = rows[0] ?? 1
  const gridW = width - PAD * 2
  const gridH = height - PAD * 2 - HEADER_H - GAP
  const cellW = (gridW - GAP * (perRow - 1)) / perRow
  const cellH = rows.length ? (gridH - GAP * (rows.length - 1)) / rows.length : gridH

  const photos = await Promise.all(slot.items.map((it) => photoDataUri(it.image, cellW, cellH - STRIP_H)))

  let index = 0
  const rowEls = rows.map((n, r) => {
    const cells = slot.items.slice(index, index + n).map((it, i) => (
      <Cell key={it.listingId} item={it} photo={photos[index + i] ?? null} width={cellW} height={cellH} />
    ))
    index += n
    return (
      <div key={r} style={{ display: 'flex', justifyContent: 'center', gap: GAP }}>
        {cells}
      </div>
    )
  })

  const fonts = await loadFonts()
  const image = new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width,
          height,
          padding: PAD,
          background: C.cream,
          fontFamily: 'Source Sans 3',
          color: C.ink,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            height: HEADER_H,
            paddingBottom: 16,
            marginBottom: GAP,
            borderBottom: `3px solid ${C.green}`,
          }}
        >
          <div style={{ display: 'flex', fontSize: 56, fontWeight: 900, color: C.green }}>{slot.header}</div>
          <div style={{ display: 'flex', fontSize: 28, fontWeight: 600, color: C.muted }}>
            {`Photo ${slot.slot} of ${total}`}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>{rowEls}</div>
      </div>
    ),
    {
      width,
      height,
      fonts: [
        { name: 'Source Sans 3', data: fonts.semibold, weight: 600, style: 'normal' },
        { name: 'Source Sans 3', data: fonts.black, weight: 900, style: 'normal' },
      ],
    },
  )

  // Facebook recompresses on upload, so a 256-colour palette costs nothing
  // visible and cuts the file sharply, as Sale Fairy did with Pillow.
  const png = Buffer.from(await image.arrayBuffer())
  return sharp(png).png({ palette: true, colours: 256, compressionLevel: 9 }).toBuffer()
}

