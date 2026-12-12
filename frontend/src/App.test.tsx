// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import type { Overview, ProductPage, SalesSeries } from './api'
import { useApi } from './useApi'

const values = {
  gross_revenue: '12345.67', returned_value: '100.00', net_revenue: '12245.67',
  gross_units: 2468, returned_units: 12, net_units: 2456,
}
const overview: Overview = { ...values, total_revenue: values.gross_revenue, currency: 'GBP', order_count: 337, product_count: 1,
  transaction_count: 456, coverage: { start_date: '2011-01-02', end_date: '2011-01-02', active_days: 1 } }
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
  vi.useRealTimers()
})

function mockApi(mode: 'filled' | 'empty' | 'unavailable' = 'filled') {
  const request = vi.fn(async (path: string) => {
    const url = new URL(path, 'http://localhost')
    if (url.pathname === '/api/ready') return new Response(null, { status: mode === 'unavailable' ? 503 : 200 })
    if (url.pathname === '/api/capabilities') return Response.json({ mode: 'demo', administrative_actions: false, admin_token_required: false })
    if (url.pathname === '/api/health') return Response.json({ status: 'ok', service: 'rippleops' })
    if (mode === 'unavailable') return new Response(null, { status: 503 })
    if (url.pathname === '/api/analytics/returns') {
      const returns = { returned_units: 12, returned_value: '100.00', return_lines: 9, cancelled_lines: 3 }
      return Response.json({ ...returns, granularity: 'monthly', points: [{ ...returns, period: '2011-01-01' }] })
    }
    if (url.pathname === '/api/inventory/assumptions') return Response.json({ synthetic: true, currency: 'GBP', assumptions: {} })
    if (url.pathname === '/api/forecast/results') return Response.json({ run: null, products: [] })
    if (url.pathname === '/api/forecast/models') return Response.json([])
    if (url.pathname === '/api/forecast/metrics') return Response.json({ run: null, overall: [], windows: [], products: [] })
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

function metricValue(label: string) {
  return Array.from(host.querySelectorAll('dt'))
    .find(term => term.firstChild?.textContent?.trim() === label)?.nextElementSibling?.textContent
}

it('shows loading when returning to a previous request while a new response is pending', async () => {
  let firstRequest = true
  const signals: AbortSignal[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: { signal: AbortSignal }) => {
    signals.push(signal)
    if (firstRequest) {
      firstRequest = false
      return Response.json({ value: 'Original result' })
    }
    return new Promise<Response>(() => {})
  }))

  function RequestStatus({ url }: { url: string }) {
    const request = useApi<{ value: string }>(url)
    return <div>{request.status === 'ready' ? request.data.value : request.status}</div>
  }

  await act(async () => root.render(<RequestStatus url="/first" />))
  expect(host.textContent).toBe('Original result')
  await act(async () => root.render(<RequestStatus url="/second" />))
  expect(host.textContent).toBe('loading')
  await act(async () => root.render(<RequestStatus url="/first" />))
  expect(host.textContent).toBe('loading')
  expect(signals[1].aborted).toBe(true)
  expect(signals[2].aborted).toBe(false)
})

it('keeps a single active navigation link in sync with hash navigation', async () => {
  mockApi()
  await render()
  for (const page of ['sales', 'forecast', 'inventory', 'models', 'overview']) {
    await act(async () => {
      history.replaceState(null, '', '#' + page)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    const active = host.querySelectorAll('nav a[aria-current="page"]')
    expect(active).toHaveLength(1)
    expect(active[0].getAttribute('href')).toBe('#' + page)
    expect(host.querySelector('h1')?.textContent).toBe(active[0].textContent)
  }
})

it('renders historical, validation and future forecast values from the API', async () => {
  const run = { id: 1, model: 'Naive', status: 'completed', finished_at: '2026-12-03',
    details: { horizon: 28, training_end: '2011-12-09' } }
  const request = vi.fn(async (path: string) => {
    if (path === '/api/health') return Response.json({ status: 'ok', service: 'rippleops' })
    if (path === '/api/forecast/results') {
      return Response.json({ run, products: [{ product_id: 'A', description: 'Paper' }] })
    }
    if (path.startsWith('/api/forecast/products/A?run_id=1')) {
      return Response.json({ run, segment: 'Lumpy', available_models: ['Naive', 'AutoETS'],
        model: path.includes('AutoETS') ? 'AutoETS' : 'Naive',
        history: [{ date: '2011-12-08', y: 17, predicted: null }],
        validation: [{ date: '2011-12-09', y: 25, predicted: 20 }],
        future: [{ date: '2011-12-10', y: null, predicted: 23, lower: 15, upper: 40 }],
      })
    }
    throw new Error('Unexpected request ' + path)
  })
  vi.stubGlobal('fetch', request)
  await render('forecast')
  expect(host.textContent).toContain('Naive')
  expect(host.textContent).toContain('Paper')
  expect(host.textContent).toContain('Backtest actual versus predicted demand')
  expect(host.textContent).toContain('28-day forecast')
  expect(host.textContent).toContain('2011-12-10')
  expect(host.textContent).toContain('23')
  expect(host.textContent).toContain('Lumpy demand')
  expect(host.querySelector('svg polygon')).not.toBeNull()
  const model = host.querySelectorAll('select')[1]
  await act(async () => {
    model.value = 'AutoETS'
    model.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(request).toHaveBeenCalledWith('/api/forecast/products/A?run_id=1&model=AutoETS', { signal: expect.any(AbortSignal) })
})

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
    expect(host.querySelector('.sales-chart-note')?.textContent).toBe('Partial month coverage: 2 Jan 2011')
    expect(host.querySelector('table[aria-label="Top products"]')?.textContent).toContain('Ceramic dish')
    expect(request).toHaveBeenCalledWith('/api/analytics/overview', { signal: expect.any(AbortSignal) })
    expect(request).toHaveBeenCalledWith('/api/analytics/products?sort=units&limit=5', { signal: expect.any(AbortSignal) })
  })

  it('shows date-filtered daily and monthly charts', async () => {
    const request = mockApi()
    await render('sales')
    expect(host.textContent).toContain('Daily net revenue')
    expect(host.textContent).toContain('Monthly net revenue')
    expect(metricValue('Return lines')).toBe('9')
    expect(metricValue('Cancelled lines')).toBe('3')
    const from = host.querySelector<HTMLInputElement>('input[type=date]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(from, '2011-01-01')
      from.dispatchEvent(new Event('input', { bubbles: true }))
      from.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => host.querySelector<HTMLFormElement>('form')!.requestSubmit())
    expect(host.querySelector('.date-filter-period strong')?.textContent).toBe('From 1 Jan 2011')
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

  it('loads product demand history and explains when a replenishment forecast is missing', async () => {
    const request = mockApi()
    await render('inventory')
    expect(host.textContent).toContain('No forecast available for replenishment')
    expect(host.textContent).toContain('4.25')
    expect(host.textContent).toContain('Monthly demand for B-12')
    expect(request).toHaveBeenCalledWith('/api/analytics/sales?granularity=monthly&stock_code=B-12', { signal: expect.any(AbortSignal) })
  })

  it('shows the model evaluation empty state without fetching analytics', async () => {
    const request = mockApi()
    await render('models')
    expect(host.textContent).toContain('No evaluation runs yet.')
    expect(host.textContent).toContain('Read-only demo')
    expect(host.querySelector('main [role="alert"]')).toBeNull()
    expect(request.mock.calls.every(([path]) => !path.startsWith('/api/analytics'))).toBe(true)
  })
})

it('renders measured model metrics and the selected model', async () => {
  const run = { id: 1, status: 'completed', model: 'Naive', details: { horizon: 28 } }
  const metric = { model: 'Naive', mae: 2, rmse: 3, wape: 0.2, bias: -1, mase: 0.9,
    products: 100, predictions: 8400, training_seconds: 1.25 }
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.startsWith('/api/forecast/models')) return Response.json([run])
    if (path.startsWith('/api/forecast/comparison')) return Response.json({
      run, weekly: [metric], segments: [{ ...metric, segment: 'Smooth' }], horizons: [], policy: { Smooth: 'Naive' },
      intervals: [{ model: 'Naive', coverage: 0.8, mean_width: 20, predictions: 100, level: 90 }],
    })
    if (path.startsWith('/api/forecast/metrics')) return Response.json({
      run, overall: [metric], windows: [{ ...metric, cutoff: '2011-11-11' }], products: [],
    })
    return Response.json({ status: 'ok', service: 'rippleops' })
  }))
  await render('models')
  expect(metricValue('Best-performing model')).toBe('Naive')
  expect(host.querySelector('[aria-label="Model comparison"]')?.textContent).toContain('20.00%')
  expect(host.querySelector('[aria-label="Evaluation windows"]')?.textContent).toContain('2011-11-11')
  expect(host.querySelector('[aria-label="Weekly demand evaluation"]')?.textContent).toContain('20.00%')
  expect(host.querySelector('[aria-label="Daily performance by demand segment"]')?.textContent).toContain('Smooth')
  expect(host.querySelector('[aria-label="Prediction interval evaluation"]')?.textContent).toContain('80.00%')
})


it('recalculates the synthetic replenishment when assumed stock changes', async () => {
  vi.useFakeTimers()
  const analytics = mockApi()
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/inventory/assumptions') return Response.json({
      synthetic: true, currency: 'GBP', assumptions: {
        current_stock: 0, lead_time_days: 7, service_level: .95, minimum_order_quantity: 1, budget: 100, unit_cost: 1,
      },
    })
    if (path === '/api/forecast/results') return Response.json({
      run: { id: 1 }, products: [{ product_id: 'B-12', description: 'Ceramic dish' }],
    })
    if (path === '/api/inventory/recommendation') {
      const { assumptions } = JSON.parse(String(init?.body))
      return Response.json({
        model: 'Naive', expected_lead_time_demand: 10, safety_stock: 2, reorder_point: 12,
        suggested_quantity: Math.max(0, 12 - assumptions.current_stock), purchase_cost: 0,
        remaining_budget: 100, budget_limited: false, uncertainty_source: 'held_out_errors',
      })
    }
    if (path === '/api/inventory/scenarios') return Response.json({
      scenarios: [{ name: 'Base', lead_time_demand: 10, stockout_units: 0, excess_stock_units: 2, projected_stock_after_receipt: 2 }],
    })
    return analytics(path)
  })
  vi.stubGlobal('fetch', request)
  await render('inventory')
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  expect(metricValue('Suggested purchase quantity')).toBe('12')
  expect(host.querySelector('[aria-label="Simulated inventory scenarios"]')?.textContent).toContain('Base')
  const stock = Array.from(host.querySelectorAll('label')).find(label => label.textContent === 'Current stock (units)')?.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(stock, '5')
    stock.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  expect(metricValue('Suggested purchase quantity')).toBe('7')
})
