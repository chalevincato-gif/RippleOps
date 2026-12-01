export async function checkHealth(signal?: AbortSignal): Promise<void> {
  const response = await fetch('/api/health', { signal })
  if (!response.ok) throw new Error('API unavailable')
  const payload = await response.json()
  if (payload?.status !== 'ok' || payload?.service !== 'rippleops') {
    throw new Error('Unexpected API response')
  }
}
