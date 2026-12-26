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

  it('trusts both tunnel hosts, the owner app and the sale page, without LAN_IP', async () => {
    vi.stubEnv('LAN_IP', '')
    const config = await loadConfig()
    expect(config.allowedDevOrigins).toEqual(['moving.thefairies.ie', 'sale.thefairies.ie'])
  })

  it('also trusts LAN_IP when it is set', async () => {
    vi.stubEnv('LAN_IP', '192.168.1.20')
    const config = await loadConfig()
    expect(config.allowedDevOrigins).toEqual([
      'moving.thefairies.ie',
      'sale.thefairies.ie',
      '192.168.1.20',
    ])
  })
})
