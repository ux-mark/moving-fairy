import { NextRequest } from 'next/server'
import { getManifest, getShipment } from '@/mcp'
import { getAuthenticatedProfile } from '@/lib/auth'
import { buildInventoryPdf, type InventoryBox } from '@/lib/pdf/inventory-pdf'

// GET /api/shipments/:id/inventory-pdf — letter-size inventory + cut-out labels
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, profile } = await getAuthenticatedProfile()
  if (!user || !profile) {
    return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })
  }

  const { id } = await params
  const ship = await getShipment(id)
  if (!ship || ship.user_profile_id !== profile.id) {
    return Response.json({ ok: false, error: 'Shipment not found' }, { status: 404 })
  }

  try {
    const manifest = await getManifest(id)

    const boxes: InventoryBox[] = manifest.boxes.map((boxRow) => ({
      label: boxRow.box.label,
      room_name: boxRow.box.room_name,
      biosecurity: boxRow.box.is_biosecurity,
      items: boxRow.items.map(({ box_item, item_assessment }) => {
        const flag = item_assessment?.biosecurity_flag
        return {
          name: item_assessment?.item_name ?? box_item.item_name ?? '',
          description: item_assessment?.item_description ?? null,
          biosecurity:
            flag === 'declare' || flag === 'high_risk' || flag === 'prohibited'
              ? flag
              : null,
        }
      }),
    }))

    const pdf = await buildInventoryPdf({
      boxes,
      shipper: {
        name: profile.full_name,
        fromAddress: profile.from_address,
        toAddress: profile.to_address,
        reference: profile.mover_reference,
      },
    })
    const filename = `inventory-${manifest.shipment.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.pdf`

    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error'
    return Response.json({ ok: false, error: message }, { status: 500 })
  }
}
