import { useEffect, useState } from 'react'
import { getJson } from './api'

export type ApiState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

export function useApi<T>(url: string, refresh = 0): ApiState<T> {
  const [result, setResult] = useState<{ url: string; state: ApiState<T> }>()
  useEffect(() => {
    const controller = new AbortController()
    getJson<T>(url, controller.signal).then(
      data => {
        if (!controller.signal.aborted) setResult({ url, state: { status: 'ready', data } })
      },
      error => {
        if (!controller.signal.aborted) {
          setResult({ url, state: { status: 'error', message: error instanceof Error ? error.message : 'Sales data request failed.' } })
        }
      },
    )
    return () => controller.abort()
  }, [url, refresh])
  return result?.url === url ? result.state : { status: 'loading' }
}
