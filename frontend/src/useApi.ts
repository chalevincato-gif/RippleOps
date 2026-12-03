import { useEffect, useState } from 'react'
import { getJson } from './api'

export type ApiState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

export function useApi<T>(url: string, refresh = 0): ApiState<T> {
  const [result, setResult] = useState<{ url: string; state: ApiState<T> }>()
  useEffect(() => {
    const controller = new AbortController()
    const timeout = AbortSignal.timeout(15000)
    const signal = AbortSignal.any([controller.signal, timeout])
    getJson<T>(url, signal).then(
      data => {
        if (!controller.signal.aborted) setResult({ url, state: { status: 'ready', data } })
      },
      error => {
        if (!controller.signal.aborted) {
          setResult({ url, state: { status: 'error', message: timeout.aborted ? 'The request timed out. Refresh to try again.' :
            error instanceof Error ? error.message : 'Data request failed.' } })
        }
      },
    )
    return () => controller.abort()
  }, [url, refresh])
  return result?.url === url ? result.state : { status: 'loading' }
}
