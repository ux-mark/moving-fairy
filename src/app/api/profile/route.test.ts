import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetAuthenticatedProfile, mockUpdateUserProfile } = vi.hoisted(() => ({
  mockGetAuthenticatedProfile: vi.fn(),
  mockUpdateUserProfile: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  getAuthenticatedProfile: (...a: unknown[]) => mockGetAuthenticatedProfile(...a),
}))

vi.mock('@/mcp', () => ({
  updateUserProfile: (...a: unknown[]) => mockUpdateUserProfile(...a),
}))

import { PATCH } from './route'

const PROFILE = {
  id: 'profile-1',
  departure_country: 'US',
  arrival_country: 'IE',
  onward_country: null,
  anthropic_api_key: 'secret',
  full_name: null,
  from_address: null,
  to_address: null,
  mover_reference: null,
}

function patch(body: unknown) {
  return PATCH(
    new Request('http://localhost/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

describe('PATCH /api/profile — shipping details', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetAuthenticatedProfile.mockResolvedValue({ user: { id: 'auth-1' }, profile: PROFILE })
    mockUpdateUserProfile.mockImplementation(async (_id: string, changes: Record<string, unknown>) => ({
      ...PROFILE,
      ...changes,
    }))
  })

  it('saves trimmed name, addresses and mover reference', async () => {
    const res = await patch({
      full_name: '  Ada Byrne ',
      from_address: '12 Elm St\nBoston MA',
      to_address: '3 Quay Rd, Cork',
      mover_reference: ' MV-4471 ',
    })
    expect(res.status).toBe(200)
    expect(mockUpdateUserProfile).toHaveBeenCalledWith('profile-1', {
      full_name: 'Ada Byrne',
      from_address: '12 Elm St\nBoston MA',
      to_address: '3 Quay Rd, Cork',
      mover_reference: 'MV-4471',
    })
    const json = await res.json()
    expect(json.profile.mover_reference).toBe('MV-4471')
    expect(json.profile).not.toHaveProperty('anthropic_api_key')
  })

  it('clears a field sent as blank or null', async () => {
    await patch({ full_name: '   ', to_address: null })
    expect(mockUpdateUserProfile).toHaveBeenCalledWith('profile-1', { full_name: null, to_address: null })
  })

  it.each([
    ['full_name', 120],
    ['from_address', 500],
    ['to_address', 500],
    ['mover_reference', 255],
  ])('refuses %s over %i characters', async (key, max) => {
    const res = await patch({ [key]: 'x'.repeat(max + 1) })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(`${key} must be ${max} characters or fewer`)
    expect(mockUpdateUserProfile).not.toHaveBeenCalled()
  })

  it('accepts a field at exactly its limit', async () => {
    const res = await patch({ full_name: 'x'.repeat(120) })
    expect(res.status).toBe(200)
  })

  it('refuses a non-string value', async () => {
    const res = await patch({ mover_reference: 4471 })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('mover_reference must be a string')
  })
})
