import { useEffect, useState } from 'react'
import { useApi } from './useApi'

type Assumptions = {
  lead_time_days: number; service_level: number; current_stock: number;
  minimum_order_quantity: number; budget: number; unit_cost: number
}
type Defaults = { synthetic: true; currency: string; assumptions: Assumptions }
type Products = { run: { id: number } | null; products: { product_id: string; description: string | null }[] }
type Recommendation = {
  currency: string; model: string; expected_lead_time_demand: number; safety_stock: number; reorder_point: number;
  suggested_quantity: number; purchase_cost: number; remaining_budget: number; budget_limited: boolean;
  uncertainty_source: string
}
type Scenario = { name: string; lead_time_demand: number; stockout_units: number; excess_stock_units: number; projected_stock_after_receipt: number }
const fields = [
  ['lead_time_days', 'Supplier lead time (days)', 1, 28, 1],
  ['service_level', 'Service level (%)', 50, 99.9, 0.1],
  ['current_stock', 'Current stock (units)', 0, undefined, 1],
  ['minimum_order_quantity', 'Minimum order quantity (units)', 1, undefined, 1],
  ['budget', 'Purchasing budget (GBP)', 0, undefined, 0.01],
  ['unit_cost', 'Purchase cost per unit (GBP)', 0.01, undefined, 0.01],
] as const
const format = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })

async function simulate<T>(endpoint: string, body: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/inventory/' + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail : 'Unable to calculate the inventory simulation.')
  }
  return await response.json() as T
}

function Planner({ defaults, results }: { defaults: Defaults; results: Products }) {
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState<Partial<Record<keyof Assumptions, string>>>({})
  const product = selected || results.products[0].product_id
  const values = fields.map(([key]) => draft[key] ?? String(key === 'service_level'
    ? Math.round(defaults.assumptions[key] * 1000) / 10 : defaults.assumptions[key]))
  const valid = fields.every(([, , min, max, step], index) => {
    const value = Number(values[index])
    return values[index] !== '' && Number.isFinite(value) && value >= min &&
      (max === undefined || value <= max) && (step !== 1 || Number.isInteger(value))
  })
  const assumptions = Object.fromEntries(fields.map(([key], index) =>
    [key, Number(values[index]) / (key === 'service_level' ? 100 : 1)]))
  const body = valid ? JSON.stringify({ product_id: product, run_id: results.run?.id, assumptions }) : ''
  const [result, setResult] = useState<{ body: string; recommendation?: Recommendation; scenarios?: Scenario[]; error?: string }>()

  useEffect(() => {
    if (!body) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const [recommendation, { scenarios }] = await Promise.all([
          simulate<Recommendation>('recommendation', body, controller.signal),
          simulate<{ scenarios: Scenario[] }>('scenarios', body, controller.signal),
        ])
        if (!controller.signal.aborted) setResult({ body, recommendation, scenarios })
      } catch (error) {
        if (!controller.signal.aborted) setResult({ body, error: error instanceof Error ? error.message : 'Simulation failed.' })
      }
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [body])

  const current = result?.body === body ? result : undefined
  const recommendation = current?.recommendation
  const currency = new Intl.NumberFormat('en-GB', { style: 'currency', currency: defaults.currency })
  const metrics: [string, string][] = recommendation ? [
    ['Expected lead-time demand', format.format(recommendation.expected_lead_time_demand)],
    ['Safety stock', format.format(recommendation.safety_stock)],
    ['Reorder point', format.format(recommendation.reorder_point)],
    ['Suggested purchase quantity', format.format(recommendation.suggested_quantity)],
    ['Simulated purchase cost', currency.format(recommendation.purchase_cost)],
    ['Remaining budget', currency.format(recommendation.remaining_budget)],
  ] : []

  return <>
    <label>Forecast product <select value={product} onChange={event => setSelected(event.target.value)}>
      {results.products.map(item => <option key={item.product_id} value={item.product_id}>
        {item.product_id} {item.description}</option>)}
    </select></label>
    <fieldset className="filters">
      <legend>Synthetic inventory and supplier inputs</legend>
      {fields.map(([key, label, min, max, step], index) => <label key={key}>{label}
        <input type="number" value={values[index]} min={min} max={max} step={step}
          onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
      </label>)}
    </fieldset>
    {!valid && <p role="status">Enter assumptions within the stated ranges.</p>}
    {valid && !current && <p role="status">Calculating simulated outcomes…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {recommendation && <>
      <h3>Simulated replenishment</h3>
      <dl className="metrics">{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p>Demand forecast model {recommendation.model}. Uncertainty source {recommendation.uncertainty_source.replaceAll('_', ' ')}.</p>
      {recommendation.budget_limited && <p>The budget limits the suggested purchase.</p>}
    </>}
    {!!current?.scenarios?.length && <div className="table-wrap">
      <table aria-label="Simulated inventory scenarios"><thead><tr><th>Scenario</th><th>Lead-time demand</th>
        <th>Stockout units</th><th>Excess units</th><th>Stock after receipt</th></tr></thead>
        <tbody>{current.scenarios.map(row => <tr key={row.name}><td>{row.name.replaceAll('_', ' ')}</td>
          <td>{format.format(row.lead_time_demand)}</td><td>{format.format(row.stockout_units)}</td>
          <td>{format.format(row.excess_stock_units)}</td><td>{format.format(row.projected_stock_after_receipt)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </>
}

export function InventoryPlanner() {
  const defaults = useApi<Defaults>('/api/inventory/assumptions')
  const results = useApi<Products>('/api/forecast/results')
  return <section className="panel">
    <h2>Inventory planning simulator</h2>
    <p>All inventory and supplier inputs are synthetic. The simulation uses predicted demand from the historical retail dataset.</p>
    {defaults.status === 'error' && <p role="alert">{defaults.message}</p>}
    {results.status === 'error' && <p role="alert">{results.message}</p>}
    {(defaults.status === 'loading' || results.status === 'loading') && <p role="status">Loading inventory planner…</p>}
    {defaults.status === 'ready' && results.status === 'ready' && (results.data.run && results.data.products.length
      ? <Planner key={results.data.run.id} defaults={defaults.data} results={results.data} />
      : <p className="empty">Train a demand forecast to simulate replenishment.</p>)}
  </section>
}
