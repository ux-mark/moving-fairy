// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadConfig() {
  vi.resetModules()
  return (await import('./next.config')).default
}

describe('next.config allowedDevOrigins', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('trusts the moving.thefairies.ie tunnel without LAN_IP', async () => {
    vi.stubEnv('LAN_IP', '')
    const config = await loadConfig()
    expect(config.allowedDevOrigins).toEqual(['moving.thefairies.ie'])
  })

  it('also trusts LAN_IP when it is set', async () => {
    vi.stubEnv('LAN_IP', '192.168.1.20')
    const config = await loadConfig()
    expect(config.allowedDevOrigins).toEqual(['moving.thefairies.ie', '192.168.1.20'])
  })
})
