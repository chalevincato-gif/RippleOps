export type Granularity = 'daily' | 'monthly'
export type DateRange = { start_date: string; end_date: string }
type Decimal = string

export interface SalesMetrics {
  gross_revenue: Decimal
  returned_value: Decimal
  net_revenue: Decimal
  gross_units: number
  returned_units: number
  net_units: number
}

export interface Overview extends SalesMetrics {
  total_revenue: Decimal
  currency: string
  transaction_count: number
  order_count: number
  product_count: number
  coverage: SalesCoverage | null
}

export interface SalesCoverage {
  start_date: string
  end_date: string
  active_days: number
}

export interface SalesPoint extends SalesMetrics {
  period: string
}

export interface SalesSeries {
  granularity: Granularity
  points: SalesPoint[]
}

export interface ReturnMetrics {
  returned_units: number
  returned_value: Decimal
  return_lines: number
  cancelled_lines: number
}

export interface ReturnAnalysis extends ReturnMetrics {
  granularity: Granularity
  points: (ReturnMetrics & { period: string })[]
}

export interface Product extends SalesMetrics {
  stock_code: string
  description: string | null
  units_per_day: Decimal
  revenue_share: Decimal
}

export interface ProductPage {
  items: Product[]
  total: number
  limit: number
  offset: number
  concentration: { top_10_revenue_share: Decimal }
  distribution: { label: string; product_count: number }[]
}

export function analyticsUrl(endpoint: 'overview' | 'sales' | 'products' | 'returns', params: Record<string, string | number>) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== '') query.set(key, String(value))
  }
  const search = query.toString()
  return '/api/analytics/' + endpoint + (search ? '?' + search : '')
}

export async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('Unable to reach the RippleOps API. Check that the backend is running.')
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const detail = typeof payload?.detail === 'string' ? payload.detail : undefined
    if (response.status === 503) {
      const problem = detail ?? 'Check the database connection and migration status.'
      throw new Error(url.startsWith('/api/analytics/') ? 'Sales data is temporarily unavailable. ' + problem : problem)
    }
    throw new Error(detail ?? `The API request failed (HTTP ${response.status}).`)
  }
  try {
    return await response.json() as T
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('The API returned an unreadable response.')
  }
}
