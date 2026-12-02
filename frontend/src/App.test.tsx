// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import type { Overview, ProductPage, SalesSeries } from './api'

const values = {
  gross_revenue: '12345.67', returned_value: '100.00', net_revenue: '12245.67',
  gross_units: 2468, returned_units: 12, net_units: 2456,
}
const overview: Overview = { ...values, total_revenue: values.gross_revenue, currency: 'GBP', order_count: 337, product_count: 1, transaction_count: 456 }
const products: ProductPage = {
  items: [{ ...values, stock_code: 'B-12', description: 'Ceramic dish', units_per_day: '4.25', revenue_share: '1.0' }],
  total: 1, limit: 20, offset: 0, concentration: { top_10_revenue_share: '1.0' }, distribution: [],
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  history.replaceState(null, '', '#overview')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function mockApi(mode: 'filled' | 'empty' | 'unavailable' = 'filled') {
  const request = vi.fn(async (path: string) => {
    const url = new URL(path, 'http://localhost')
    if (url.pathname === '/api/health') return Response.json({ status: 'ok', service: 'rippleops' })
    if (mode === 'unavailable') return new Response(null, { status: 503 })
    if (url.pathname === '/api/analytics/overview') return Response.json(overview)
    if (url.pathname === '/api/analytics/products') {
      return Response.json(mode === 'empty' ? { ...products, items: [], total: 0 } : products)
    }
    if (url.pathname === '/api/analytics/sales') {
      const granularity = url.searchParams.get('granularity') === 'monthly' ? 'monthly' : 'daily'
      const response: SalesSeries = {
        granularity,
        points: mode === 'empty' ? [] : [{ ...values, period: granularity === 'monthly' ? '2011-01-01' : '2011-01-02' }],
      }
      return Response.json(response)
    }
    throw new Error('Unexpected API request ' + path)
  })
  vi.stubGlobal('fetch', request)
  return request
}

async function render(page = 'overview') {
  history.replaceState(null, '', '#' + page)
  await act(async () => root.render(<App />))
}

describe('analytics dashboard', () => {
  it('shows loading while analytics requests are pending', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    await render()
    expect(host.textContent).toContain('Loading sales data')
  })

  it('shows imported overview totals and top products', async () => {
    const request = mockApi()
    await render()
    expect(host.textContent).toContain('£12,345.67')
    expect(host.textContent).toContain('2,468')
    expect(host.textContent).toContain('337')
    expect(host.textContent).toContain('Monthly sales trend')
    expect(host.querySelector('table[aria-label="Top products"]')?.textContent).toContain('Ceramic dish')
    expect(request).toHaveBeenCalledWith('/api/analytics/overview', { signal: expect.any(AbortSignal) })
    expect(request).toHaveBeenCalledWith('/api/analytics/products?sort=units&limit=5', { signal: expect.any(AbortSignal) })
  })

  it('shows date-filtered daily and monthly charts', async () => {
    const request = mockApi()
    await render('sales')
    expect(host.textContent).toContain('Daily net revenue')
    expect(host.textContent).toContain('Monthly net revenue')
    const from = host.querySelector<HTMLInputElement>('input[type=date]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(from, '2011-01-01')
      from.dispatchEvent(new Event('input', { bubbles: true }))
      from.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => host.querySelector<HTMLFormElement>('form')!.requestSubmit())
    expect(request).toHaveBeenCalledWith('/api/analytics/sales?start_date=2011-01-01&granularity=daily', { signal: expect.any(AbortSignal) })
    expect(request).toHaveBeenCalledWith('/api/analytics/sales?start_date=2011-01-01&granularity=monthly', { signal: expect.any(AbortSignal) })
  })

  it('shows a useful empty state for a period with no data', async () => {
    mockApi('empty')
    await render('sales')
    expect(host.textContent).toContain('No sales activity is available for this date range.')
    expect(host.querySelector('.metrics')).toBeNull()
  })

  it('reports API failures', async () => {
    mockApi('unavailable')
    await render()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Sales data is temporarily unavailable.')
  })

  it('loads product demand history and labels inventory quantities unavailable', async () => {
    const request = mockApi()
    await render('inventory')
    expect(host.textContent).toContain('Inventory quantities are unavailable')
    expect(host.textContent).toContain('4.25')
    expect(host.textContent).toContain('Monthly demand for B-12')
    expect(request).toHaveBeenCalledWith('/api/analytics/sales?granularity=monthly&stock_code=B-12', { signal: expect.any(AbortSignal) })
  })

  it('shows the model evaluation empty state without fetching analytics', async () => {
    const request = mockApi()
    await render('models')
    expect(host.textContent).toContain('No evaluation runs yet.')
    expect(request).toHaveBeenCalledTimes(1)
  })
})
