import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockCheckDatabase } = vi.hoisted(() => ({ mockCheckDatabase: vi.fn() }))

vi.mock('@/mcp', () => ({
  checkDatabase: (...a: unknown[]) => mockCheckDatabase(...a),
}))

import { GET } from './route'

describe('GET /api/health', () => {
  beforeEach(() => vi.clearAllMocks())

  it('answers 200 {ok: true} when the database is reachable', async () => {
    mockCheckDatabase.mockResolvedValue(true)
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('answers 503 {ok: false}, and nothing more, when it is not', async () => {
    mockCheckDatabase.mockResolvedValue(false)
    const res = await GET()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ ok: false })
  })
})
