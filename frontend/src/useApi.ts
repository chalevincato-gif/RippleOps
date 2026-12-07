import { useEffect, useState } from 'react'
import { getJson } from './api'

export type ApiState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

export function useApi<T>(url: string, refresh = 0): ApiState<T> {
  const [result, setResult] = useState<{ url: string; refresh: number; state: ApiState<T> }>()
  useEffect(() => {
    const controller = new AbortController()
    const timeout = AbortSignal.timeout(15000)
    const signal = AbortSignal.any([controller.signal, timeout])
    getJson<T>(url, signal).then(
      data => {
        if (!controller.signal.aborted) setResult({ url, refresh, state: { status: 'ready', data } })
      },
      error => {
        if (!controller.signal.aborted) {
          setResult({ url, refresh, state: { status: 'error', message: timeout.aborted ? 'The request timed out. Try again.' :
            error instanceof Error ? error.message : 'Data request failed.' } })
        }
      },
    )
    return () => controller.abort()
  }, [url, refresh])
  return result?.url === url && result.refresh === refresh ? result.state : { status: 'loading' }
}
