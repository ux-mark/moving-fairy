import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetAuthenticatedProfile, mockDeleteBox } = vi.hoisted(() => ({
  mockGetAuthenticatedProfile: vi.fn(),
  mockDeleteBox: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  getAuthenticatedProfile: (...a: unknown[]) => mockGetAuthenticatedProfile(...a),
}))

vi.mock('@/mcp', () => ({
  deleteBox: (...a: unknown[]) => mockDeleteBox(...a),
}))

import { DELETE } from './route'
import { NextRequest } from 'next/server'

const BOX_ID = 'box-1'

function callDelete() {
  return DELETE(new NextRequest(`http://localhost/api/boxes/${BOX_ID}`, { method: 'DELETE' }), {
    params: Promise.resolve({ boxId: BOX_ID }),
  })
}

describe('DELETE /api/boxes/:boxId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetAuthenticatedProfile.mockResolvedValue({ user: { id: 'auth-1' }, profile: { id: 'profile-1' } })
    mockDeleteBox.mockResolvedValue(undefined)
  })

  it('refuses a signed-out caller without touching the box', async () => {
    mockGetAuthenticatedProfile.mockResolvedValue({ user: null, profile: null })
    const res = await callDelete()
    expect(res.status).toBe(401)
    expect(mockDeleteBox).not.toHaveBeenCalled()
  })

  it('deletes an empty box for its owner', async () => {
    const res = await callDelete()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mockDeleteBox).toHaveBeenCalledWith(BOX_ID, 'profile-1')
  })

  it.each([
    ['Box not found', 404],
    ['Only empty boxes can be deleted — remove its items first', 409],
    ['Shipped boxes cannot be deleted', 400],
    ['connection reset', 500],
  ])('maps "%s" to %i', async (message, status) => {
    mockDeleteBox.mockRejectedValue(new Error(message))
    const res = await callDelete()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ ok: false, error: message })
  })
})
