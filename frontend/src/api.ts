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
}

export interface SalesPoint extends SalesMetrics {
  period: string
}

export interface SalesSeries {
  granularity: Granularity
  points: SalesPoint[]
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

export function analyticsUrl(endpoint: 'overview' | 'sales' | 'products', params: Record<string, string | number>) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== '') query.set(key, String(value))
  }
  const search = query.toString()
  return '/api/analytics/' + endpoint + (search ? '?' + search : '')
}

export async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    if (url.startsWith('/api/forecast/')) {
      const payload = await response.json().catch(() => null)
      throw new Error(typeof payload?.detail === 'string' ? payload.detail : `Forecast request failed (HTTP ${response.status}).`)
    }
    if (response.status === 503) {
      throw new Error('Sales data is temporarily unavailable. Check the database connection and migration status.')
    }
    throw new Error(`Sales data request failed (HTTP ${response.status}).`)
  }
  return await response.json() as T
}
