import type { Page } from '@playwright/test'
import type { Overview, ProductPage, SalesMetrics, SalesSeries } from '../src/api'

const totals: SalesMetrics = {
  gross_revenue: '20476260.45', returned_value: '1462424.18', net_revenue: '19013836.27',
  gross_units: 11455907, returned_units: 1046134, net_units: 10409773,
}
const overview: Overview = {
  ...totals, total_revenue: totals.gross_revenue, currency: 'GBP', order_count: 41938,
  transaction_count: 1010534, product_count: 2,
  coverage: { start_date: '2009-12-01', end_date: '2011-12-09', active_days: 604 },
}
const completeMonthOverview: Record<string, Partial<Overview>> = {
  '2011-10-01/2011-10-31': { net_revenue: '1032000.00', gross_revenue: '1100000.00', returned_value: '68000.00', order_count: 2100 },
  '2011-11-01/2011-11-30': { net_revenue: '4456000.00', gross_revenue: '4560000.00', returned_value: '104000.00', order_count: 2500 },
}
const catalog = [
  { product_id: 'B-12', description: 'Ceramic dish' },
  { product_id: 'R-29', description: 'Red travel mug' },
]
const rankedProducts: ProductPage = {
  items: catalog.map(({ product_id, description }) => ({
    ...totals, stock_code: product_id, description, units_per_day: '4.25', revenue_share: '0.50',
  })),
  total: 2, limit: 20, offset: 0, concentration: { top_10_revenue_share: '1.0' }, distribution: [],
}
const run = {
  id: 3, status: 'completed', model: 'Naive', finished_at: '2026-12-03', error: null,
  details: { horizon: 28, interval_level: 0.9, training_end: '2011-12-09', products: 2 },
}
const olderRun = { ...run, id: 2, model: 'AutoETS' }
const scores = { model: run.model, mae: 2, rmse: 3, wape: 0.2, bias: -1, mase: 0.9, products: 2, predictions: 56 }
const assumptions = {
  current_stock: 0, lead_time_days: 7, service_level: .95, minimum_order_quantity: 1, budget: 100, unit_cost: 2,
}
const dailySales = [
  { period: '2011-11-01', gross_revenue: '625000.00', returned_value: '100000.00', net_revenue: '525000.00', gross_units: 2000, returned_units: 150, net_units: 1850 },
  { period: '2011-11-02', gross_revenue: '1032000.00', returned_value: '32000.00', net_revenue: '1000000.00', gross_units: 3000, returned_units: 50, net_units: 2950 },
  { period: '2011-11-03', gross_revenue: '1456000.00', returned_value: '56000.00', net_revenue: '1400000.00', gross_units: 4000, returned_units: 60, net_units: 3940 },
  { period: '2011-11-08', gross_revenue: '25000.00', returned_value: '50000.00', net_revenue: '-25000.00', gross_units: 100, returned_units: 180, net_units: -80 },
]

export async function installApiFixtures(page: Page, unexpectedRequests: string[]) {
  await page.route('**/api/**', async route => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    const method = request.method()
    const selectedRun = searchParams.get('run_id') === '2' ? olderRun : run
    const selectedScore = { ...scores, model: selectedRun.model, wape: selectedRun.id === 2 ? .9739 : scores.wape }
    const otherScore = { ...scores, model: 'TSB', wape: 1.12 }

    let json: object | undefined
    if (method === 'GET') {
      switch (pathname) {
        case '/api/health':
        case '/api/ready':
          json = { status: 'ok', service: 'rippleops' }
          break
        case '/api/capabilities':
          json = { mode: 'demo', administrative_actions: false, admin_token_required: false }
          break
        case '/api/analytics/overview':
          json = { ...overview, ...completeMonthOverview[searchParams.get('start_date') + '/' + searchParams.get('end_date')] }
          break
        case '/api/analytics/sales': {
          const granularity = searchParams.get('granularity') === 'daily' ? 'daily' : 'monthly'
          const start = searchParams.get('start_date') ?? ''
          const end = searchParams.get('end_date') ?? ''
          const stockCode = searchParams.get('stock_code')
          const first = granularity === 'monthly' ? start.slice(0, 7) : start
          const series = granularity === 'daily' ? dailySales : [
            { ...totals, period: '2011-09-01', net_revenue: '625000.00' },
            { ...totals, period: '2011-10-01', net_revenue: '1032000.00' },
            { ...totals, period: '2011-11-01', net_revenue: '4456000.00' },
            { ...totals, period: '2011-12-01', net_revenue: '432000.00' },
          ]
          const points = series.filter(({ period }) => period >= first && (!end || period <= end))
            .map(point => stockCode === 'B-12' && granularity === 'monthly' ? {
              ...point, gross_units: point.period === '2011-11-01' ? 1500 : 1200,
            } : point)
          json = { granularity, points } satisfies SalesSeries
          break
        }
        case '/api/analytics/products':
          json = searchParams.get('sort') === 'revenue'
            ? { ...rankedProducts, items: [...rankedProducts.items].reverse() }
            : rankedProducts
          break
        case '/api/analytics/returns': {
          const returns = { returned_units: 12, returned_value: '120.00', return_lines: 9, cancelled_lines: 3 }
          json = { ...returns, granularity: 'monthly', points: [{ ...returns, period: '2011-11-01' }] }
          break
        }
        case '/api/forecast/results':
          json = { run, products: catalog }
          break
        case '/api/forecast/models':
          json = [run, olderRun]
          break
        case '/api/forecast/metrics':
          json = {
            run: selectedRun, overall: [otherScore, selectedScore], windows: [{ ...selectedScore, cutoff: '2011-11-11' }],
            products: [], product_ids: catalog.map(item => item.product_id),
          }
          break
        case '/api/forecast/comparison':
          json = {
            weekly: [{ ...selectedScore, wape: selectedRun.id === 2 ? .6073 : .14 }, { ...otherScore, wape: .5802 }],
            horizons: [], segments: [{ ...selectedScore, segment: 'Smooth' }],
            policy: { Smooth: selectedRun.model },
            intervals: [{ model: selectedRun.model, coverage: .8, mean_width: 20, predictions: 56, level: 90 }],
          }
          break
        case '/api/forecast/segments':
          json = { segments: [{ segment: 'Smooth', products: 2, zero_frequency: .25, training_units: 862 }] }
          break
        case '/api/inventory/assumptions':
          json = { synthetic: true, currency: 'GBP', assumptions }
          break
        default:
          if (catalog.some(item => pathname === '/api/forecast/products/' + item.product_id + '/diagnostics')) {
            json = { segment: 'Smooth', zero_frequency: .25, adi: 1.5, cv2: .3, metrics: [selectedScore] }
          } else if (catalog.some(item => pathname === '/api/forecast/products/' + item.product_id)) {
            const prediction = searchParams.get('model') === 'AutoETS' ? 31 : pathname.endsWith('R-29') ? 16 : 23
            json = {
              run, model: searchParams.get('model') ?? run.model, available_models: ['Naive', 'AutoETS'], segment: 'Lumpy',
              history: [{ date: '2011-12-08', y: 17, predicted: null }, { date: '2011-12-09', y: 25, predicted: null }],
              validation: [{ date: '2011-11-11', y: 15, predicted: 14 }, { date: '2011-11-12', y: 21, predicted: 19 }],
              future: [
                { date: '2011-12-10', y: null, predicted: prediction, lower: 10, upper: 45 },
                { date: '2011-12-11', y: null, predicted: prediction - 1, lower: 9, upper: 40 },
              ],
            }
          }
      }
    } else if (method === 'POST' && pathname === '/api/inventory/recommendation') {
      const { assumptions: input } = request.postDataJSON() as { assumptions: typeof assumptions }
      const shortfall = Math.max(0, 12 - input.current_stock)
      const desired = shortfall > 0 ? Math.max(shortfall, input.minimum_order_quantity) : 0
      const affordable = Math.floor(input.budget / input.unit_cost)
      const quantity = affordable < input.minimum_order_quantity ? 0 : Math.min(desired, affordable)
      const cost = quantity * input.unit_cost
      json = {
        currency: 'GBP', model: 'Naive', expected_lead_time_demand: 10, safety_stock: 2, reorder_point: 12,
        suggested_quantity: quantity, purchase_cost: cost, remaining_budget: input.budget - cost,
        budget_limited: quantity < desired, uncertainty_source: 'held_out_errors',
      }
    } else if (method === 'POST' && pathname === '/api/inventory/scenarios') {
      json = { scenarios: [{ name: 'Expected demand', lead_time_demand: 10, stockout_units: 2, excess_stock_units: 0, projected_stock_after_receipt: 4 }] }
    }

    if (!json) {
      unexpectedRequests.push(method + ' ' + pathname)
      await route.fulfill({ status: 500, json: { detail: 'Missing fixture' } })
      return
    }
    await route.fulfill({ json })
  })
}
