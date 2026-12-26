import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  FALLBACK_MODEL,
  clearModelCache,
  cliModelFor,
  pickNewest,
  sdkModelsFor,
  withModelFallback,
  type ListedModel,
  type ModelLister,
} from './models'

const LISTED: ListedModel[] = [
  { id: 'claude-sonnet-4-6', created_at: '2026-02-01T00:00:00Z' },
  { id: 'claude-sonnet-5-5', created_at: '2026-10-01T00:00:00Z' },
  { id: 'claude-opus-5-5', created_at: '2026-11-01T00:00:00Z' },
  { id: 'claude-haiku-5-5', created_at: '2026-09-01T00:00:00Z' },
  { id: 'claude-haiku-4-5-20251001', created_at: '2025-10-01T00:00:00Z' },
]

function lister(models: ListedModel[] | Error): ModelLister & { calls: number } {
  const l = {
    calls: 0,
    models: {
      list: () => {
        l.calls++
        return (async function* () {
          if (models instanceof Error) throw models
          for (const m of models) yield m
        })()
      },
    },
  }
  return l
}

describe('pickNewest', () => {
  it('takes the newest of the family by created_at, with the one before it', () => {
    expect(pickNewest(LISTED, 'sonnet')).toEqual({
      newest: 'claude-sonnet-5-5',
      previous: 'claude-sonnet-4-6',
    })
    expect(pickNewest(LISTED, 'haiku')?.newest).toBe('claude-haiku-5-5')
  })

  it('never picks another family, however new', () => {
    expect(pickNewest(LISTED, 'sonnet')?.newest).not.toBe('claude-opus-5-5')
  })

  it('returns null when the family is not listed', () => {
    expect(pickNewest([{ id: 'claude-opus-5-5', created_at: '2026-11-01T00:00:00Z' }], 'haiku')).toBeNull()
  })
})

describe('model lookup', () => {
  beforeEach(() => {
    clearModelCache()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('uses the family alias in CLI mode, so the CLI picks the newest', () => {
    expect(cliModelFor('aisling')).toBe('sonnet')
    expect(cliModelFor('light-assessment')).toBe('haiku')
  })

  it('lets the override pin an exact id, in CLI and SDK mode', async () => {
    vi.stubEnv('AISLING_MODEL', 'claude-sonnet-4-6')
    expect(cliModelFor('aisling')).toBe('claude-sonnet-4-6')
    const l = lister(LISTED)
    expect(await sdkModelsFor('aisling', l)).toEqual(['claude-sonnet-4-6'])
    expect(l.calls).toBe(0)
  })

  it('ignores the old MODEL_AISLING setting', () => {
    vi.stubEnv('MODEL_AISLING', 'claude-sonnet-4-6')
    expect(cliModelFor('aisling')).toBe('sonnet')
  })

  it('lists models once and caches the answer', async () => {
    const l = lister(LISTED)
    expect(await sdkModelsFor('aisling', l)).toEqual(['claude-sonnet-5-5', 'claude-sonnet-4-6'])
    await sdkModelsFor('aisling', l)
    expect(l.calls).toBe(1)
  })

  it('uses and logs the fallback when the list cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await sdkModelsFor('light-assessment', lister(new Error('offline')))).toEqual([
      FALLBACK_MODEL.haiku,
    ])
    expect(warn).toHaveBeenCalled()
  })

  it('falls back to the previous model on a 400 from the newest', async () => {
    const tried: string[] = []
    const result = await withModelFallback('aisling', lister(LISTED), async (model) => {
      tried.push(model)
      if (model === 'claude-sonnet-5-5') throw Object.assign(new Error('bad'), { status: 400 })
      return 'ok'
    })
    expect(result).toBe('ok')
    expect(tried).toEqual(['claude-sonnet-5-5', 'claude-sonnet-4-6'])
  })

  it('does not retry on other errors', async () => {
    const call = vi.fn(async () => {
      throw Object.assign(new Error('overloaded'), { status: 529 })
    })
    await expect(withModelFallback('aisling', lister(LISTED), call)).rejects.toThrow('overloaded')
    expect(call).toHaveBeenCalledTimes(1)
  })
})
