import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockLimit, mockCreateClient } = vi.hoisted(() => {
  const mockLimit = vi.fn()
  const mockCreateClient = vi.fn(() => ({
    from: () => ({ select: () => ({ limit: mockLimit }) }),
  }))
  return { mockLimit, mockCreateClient }
})

vi.mock('@supabase/supabase-js', () => ({ createClient: mockCreateClient }))

import { checkDatabase } from './health'

describe('checkDatabase', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role'
  })

  afterEach(() => {
    process.env = { ...saved }
    vi.restoreAllMocks()
  })

  it('is true when the query answers without an error', async () => {
    mockLimit.mockResolvedValue({ data: [], error: null })
    expect(await checkDatabase()).toBe(true)
  })

  it('is false when the query answers with an error', async () => {
    mockLimit.mockResolvedValue({ data: null, error: { message: 'relation does not exist' } })
    expect(await checkDatabase()).toBe(false)
  })

  it('is false, and does not throw, when the database cannot be reached', async () => {
    mockLimit.mockRejectedValue(new TypeError('fetch failed'))
    expect(await checkDatabase()).toBe(false)
  })

  it('is false without asking anything when the keys are missing', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    expect(await checkDatabase()).toBe(false)
    expect(mockCreateClient).not.toHaveBeenCalled()
  })
})
