// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetAuthenticatedProfile, mockGetShipment, mockGetManifest, mockBuildInventoryPdf } = vi.hoisted(() => ({
  mockGetAuthenticatedProfile: vi.fn(),
  mockGetShipment: vi.fn(),
  mockGetManifest: vi.fn(),
  mockBuildInventoryPdf: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  getAuthenticatedProfile: (...a: unknown[]) => mockGetAuthenticatedProfile(...a),
}))

vi.mock('@/mcp', () => ({
  getShipment: (...a: unknown[]) => mockGetShipment(...a),
  getManifest: (...a: unknown[]) => mockGetManifest(...a),
}))

vi.mock('@/lib/pdf/inventory-pdf', () => ({
  buildInventoryPdf: (...a: unknown[]) => mockBuildInventoryPdf(...a),
}))

import { GET } from './route'
import { NextRequest } from 'next/server'

const SHIPMENT_ID = 'ship-1'
const PROFILE = {
  id: 'profile-1',
  full_name: 'Ada Byrne',
  from_address: '12 Elm St, Boston MA',
  to_address: '3 Quay Rd, Cork',
  mover_reference: 'MV-4471',
}

function callGet() {
  return GET(new NextRequest(`http://localhost/api/shipments/${SHIPMENT_ID}/inventory-pdf`), {
    params: Promise.resolve({ id: SHIPMENT_ID }),
  })
}

function manifestItem(name: string, flag: string | null) {
  return {
    box_item: { item_name: `${name} (box copy)` },
    item_assessment: { item_name: name, item_description: `${name} description`, biosecurity_flag: flag },
  }
}

describe('GET /api/shipments/:id/inventory-pdf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetAuthenticatedProfile.mockResolvedValue({ user: { id: 'auth-1' }, profile: PROFILE })
    mockGetShipment.mockResolvedValue({ id: SHIPMENT_ID, user_profile_id: 'profile-1' })
    mockGetManifest.mockResolvedValue({
      shipment: { label: 'Boston → Cork (Sea)' },
      boxes: [
        {
          box: { label: 'WH01-KIT', room_name: 'Kitchen', is_biosecurity: true },
          items: [
            manifestItem('Wooden spoon', 'declare'),
            manifestItem('Hiking boots', 'high_risk'),
            manifestItem('Seeds', 'prohibited'),
            manifestItem('Kettle', 'none'),
            { box_item: { item_name: 'Loose mug' }, item_assessment: null },
          ],
        },
      ],
    })
    mockBuildInventoryPdf.mockResolvedValue(Buffer.from('%PDF-1.3 test'))
  })

  it('refuses a signed-out caller', async () => {
    mockGetAuthenticatedProfile.mockResolvedValue({ user: null, profile: null })
    const res = await callGet()
    expect(res.status).toBe(401)
    expect(mockGetShipment).not.toHaveBeenCalled()
  })

  it("answers 404 for another person's shipment, without reading its manifest", async () => {
    mockGetShipment.mockResolvedValue({ id: SHIPMENT_ID, user_profile_id: 'someone-else' })
    const res = await callGet()
    expect(res.status).toBe(404)
    expect(mockGetManifest).not.toHaveBeenCalled()
  })

  it('answers 404 for a shipment that does not exist', async () => {
    mockGetShipment.mockResolvedValue(null)
    const res = await callGet()
    expect(res.status).toBe(404)
  })

  it('returns the PDF as a download named after the shipment', async () => {
    const res = await callGet()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="inventory-boston-cork-sea-.pdf"')
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('%PDF-1.3 test')
  })

  it('passes the shipper details and keeps only declare-or-higher biosecurity flags', async () => {
    await callGet()
    const input = mockBuildInventoryPdf.mock.calls[0]![0]
    expect(input.shipper).toEqual({
      name: 'Ada Byrne',
      fromAddress: '12 Elm St, Boston MA',
      toAddress: '3 Quay Rd, Cork',
      reference: 'MV-4471',
    })
    expect(input.boxes).toEqual([
      {
        label: 'WH01-KIT',
        room_name: 'Kitchen',
        biosecurity: true,
        items: [
          { name: 'Wooden spoon', description: 'Wooden spoon description', biosecurity: 'declare' },
          { name: 'Hiking boots', description: 'Hiking boots description', biosecurity: 'high_risk' },
          { name: 'Seeds', description: 'Seeds description', biosecurity: 'prohibited' },
          { name: 'Kettle', description: 'Kettle description', biosecurity: null },
          { name: 'Loose mug', description: null, biosecurity: null },
        ],
      },
    ])
  })

  it('answers 500 with the error when the PDF cannot be built', async () => {
    mockBuildInventoryPdf.mockRejectedValue(new Error('font missing'))
    const res = await callGet()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ ok: false, error: 'font missing' })
  })
})
