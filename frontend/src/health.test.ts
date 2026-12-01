import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkHealth } from './health'

afterEach(() => vi.unstubAllGlobals())

describe('checkHealth', () => {
  it('calls the RippleOps health endpoint', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: 'ok', service: 'rippleops' }))
    vi.stubGlobal('fetch', fetch)
    await expect(checkHealth()).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledWith('/api/health', { signal: undefined })
  })

  it('rejects an unavailable API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
    await expect(checkHealth()).rejects.toThrow('API unavailable')
  })

  it('rejects an unexpected response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 'ok' })))
    await expect(checkHealth()).rejects.toThrow('Unexpected API response')
  })
})
