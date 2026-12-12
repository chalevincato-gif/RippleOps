import { useEffect, useState } from 'react'
import { InventoryPanel } from './analytics'
import type { DateRange } from './api'
import { EmptyState, ErrorState, LoadingState, MetricCard, Panel, StatusBadge } from './ui'
import { useApi } from './useApi'
import './planning.css'
import './inventory.css'

type Assumptions = {
  lead_time_days: number; service_level: number; current_stock: number;
  minimum_order_quantity: number; budget: number; unit_cost: number;
}
type Defaults = { synthetic: true; currency: string; assumptions: Assumptions }
type Products = { run: { id: number } | null; products: { product_id: string; description: string | null }[] }
type Recommendation = {
  currency: string; model: string; expected_lead_time_demand: number; safety_stock: number; reorder_point: number;
  suggested_quantity: number; purchase_cost: number; remaining_budget: number; budget_limited: boolean;
  uncertainty_source: string;
}
type Scenario = { name: string; lead_time_demand: number; stockout_units: number; excess_stock_units: number; projected_stock_after_receipt: number }
type SimulationOutcome = { recommendation: Recommendation; scenarios: Scenario[] } | { error: string }
const fields = [
  ['lead_time_days', 'Supplier lead time (days)', 1, 28, 1],
  ['service_level', 'Service level (%)', 50, 99.9, 0.1],
  ['current_stock', 'Current stock (units)', 0, 1e9, 1],
  ['minimum_order_quantity', 'Minimum order quantity (units)', 1, 1e9, 1],
  ['budget', 'Purchasing budget (GBP)', 0, 1e9, 0.01],
  ['unit_cost', 'Purchase cost per unit (GBP)', 0.01, 1e9, 0.01],
] as const
const format = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const descriptions: Record<string, string> = {
  backtest_lead_time_errors: 'Backtest errors aggregated over the selected lead time.',
  daily_prediction_intervals: 'Daily prediction intervals combined across the selected lead time.',
  held_out_errors: 'Held-out forecasting errors.',
  unavailable: 'No uncertainty estimate was available for this lead time.',
}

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

function Outcome({ recommendation, scenarios, assumptions, currencyCode }: {
  recommendation: Recommendation; scenarios: Scenario[]; assumptions: Assumptions; currencyCode: string;
}) {
  const currency = new Intl.NumberFormat('en-GB', { style: 'currency', currency: currencyCode })
  const { current_stock: stock, minimum_order_quantity: minimum, budget, unit_cost: unitCost } = assumptions
  const roundedDemand = Math.ceil(recommendation.expected_lead_time_demand)
  const shortfall = Math.max(0, recommendation.reorder_point - stock)
  const beforeBudget = shortfall > 0 ? Math.max(shortfall, minimum) : 0
  const affordableUnits = Math.floor(Math.round(budget * 100) / Math.round(unitCost * 100))
  return <>
    <Panel title="Replenishment recommendation" subtitle={'Based on the ' + recommendation.model + ' demand forecast.'} className="inventory-recommendation"
      action={<StatusBadge tone="warning">Simulated</StatusBadge>}>
      <dl className="metrics planning-metrics">
        <MetricCard label="Suggested purchase quantity" value={format.format(recommendation.suggested_quantity)} note="Units"
          description="Units to order under the selected stock, minimum order size, and budget assumptions." />
        <MetricCard label="Reorder point" value={format.format(recommendation.reorder_point)} note="Units"
          description="Round up expected demand over the supplier lead time, then add safety stock." />
        <MetricCard label="Expected lead-time demand" value={format.format(recommendation.expected_lead_time_demand)}
          note="Units" description="Predicted unit demand while waiting for a supplier delivery. The reorder point rounds up the full forecast total before adding safety stock." />
        <MetricCard label="Safety stock" value={format.format(recommendation.safety_stock)} note="Units"
          description="Extra units allocated to absorb demand uncertainty at the selected service level." />
      </dl>
      <dl className="inventory-calculation" aria-label="How the recommendation was calculated">
        <div>
          <dt>Reorder point</dt>
          <dd>{format.format(roundedDemand)} rounded lead-time demand + {format.format(recommendation.safety_stock)} safety stock = <strong>{format.format(recommendation.reorder_point)} units</strong></dd>
        </div>
        <div>
          <dt>Stock shortfall</dt>
          <dd>{shortfall > 0
            ? <>{format.format(recommendation.reorder_point)} reorder point − {format.format(stock)} on hand = <strong>{format.format(shortfall)} units</strong></>
            : <>Assumed stock of {format.format(stock)} units covers the reorder point.</>}</dd>
        </div>
        <div>
          <dt>Order before budget</dt>
          <dd>{shortfall > 0
            ? <>The larger of the shortfall and the {format.format(minimum)}-unit supplier minimum is <strong>{format.format(beforeBudget)} units</strong>.</>
            : <>No purchase is needed at this stock level.</>}</dd>
        </div>
      </dl>
      <p className="planning-muted">Uncertainty estimate. {descriptions[recommendation.uncertainty_source] ?? recommendation.uncertainty_source.replaceAll('_', ' ')}</p>
    </Panel>
    <Panel title="Budget impact" className="inventory-budget" action={recommendation.budget_limited && <StatusBadge tone="warning">Budget limited</StatusBadge>}>
      <dl className="metrics planning-metrics">
        <MetricCard label="Simulated purchase cost" value={currency.format(recommendation.purchase_cost)}
          description="Suggested quantity multiplied by the assumed purchase cost per unit." />
        <MetricCard label="Remaining budget" value={currency.format(recommendation.remaining_budget)}
          description="Assumed purchasing budget after the suggested order." />
      </dl>
      <p className="planning-muted">{currency.format(budget)} at {currency.format(unitCost)} per unit can buy up to {format.format(affordableUnits)} whole units.</p>
      {recommendation.budget_limited && <p className="inventory-budget-note">
        {affordableUnits < minimum
          ? <>The budget cannot cover the {format.format(minimum)}-unit supplier minimum, so the suggested order is zero.</>
          : <>The budget reduces the order from {format.format(beforeBudget)} to {format.format(recommendation.suggested_quantity)} units.</>}
      </p>}
    </Panel>
    <Panel title="Stockout and excess-stock scenarios"
      subtitle="Compare how lower, expected, and higher demand affect stock before and after replenishment.">
      {scenarios.length > 0 ? <div className="table-wrap inventory-scenario-table" tabIndex={0} role="region" aria-label="Scenario outcomes">
        <table aria-label="Simulated inventory scenarios"><thead><tr>
          <th scope="col">Scenario</th><th scope="col">Lead-time demand</th><th scope="col">Stockout units</th>
          <th scope="col">Excess units</th><th scope="col">Stock after receipt</th>
        </tr></thead>
          <tbody>{scenarios.map(row => <tr key={row.name}><th scope="row">{row.name.replaceAll('_', ' ')}</th>
            <td>{format.format(row.lead_time_demand)}</td>
            <td className={row.stockout_units > 0 ? 'planning-warning-value' : undefined}>{format.format(row.stockout_units)}</td>
            <td>{format.format(row.excess_stock_units)}</td><td>{format.format(row.projected_stock_after_receipt)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="No scenarios returned" description="The simulation returned a recommendation without scenario details." />}
      <p className="planning-muted planning-caption">Quantities are in units. Stockout shows demand unmet before receipt. Excess is stock above the reorder point after receipt.</p>
    </Panel>
  </>
}

function Planner({ defaults, runId, product }: { defaults: Defaults; runId: number; product: string }) {
  const [draft, setDraft] = useState<Partial<Record<keyof Assumptions, string>>>({})
  const [refresh, setRefresh] = useState(0)
  const values = fields.map(([key]) => draft[key] ?? String(key === 'service_level'
    ? Math.round(defaults.assumptions[key] * 1000) / 10 : defaults.assumptions[key]))
  const valid = fields.every(([, , min, max, step], index) => {
    const value = Number(values[index])
    const increment = value / step
    return values[index] !== '' && Number.isFinite(value) && value >= min && value <= max &&
      Math.abs(increment - Math.round(increment)) < 0.001
  })
  const assumptions = Object.fromEntries(fields.map(([key], index) =>
    [key, key === 'service_level' ? Math.round(Number(values[index]) * 10) / 1000 : Number(values[index])])) as Assumptions
  const body = valid ? JSON.stringify({ product_id: product, run_id: runId, assumptions }) : ''
  const [result, setResult] = useState<{ body: string; refresh: number; outcome?: SimulationOutcome }>(
    () => ({ body, refresh }),
  )
  const requestChanged = result.body !== body || result.refresh !== refresh
  if (requestChanged) setResult({ body, refresh })

  useEffect(() => {
    if (!body) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    const timer = window.setTimeout(async () => {
      try {
        const [recommendation, { scenarios }] = await Promise.all([
          simulate<Recommendation>('recommendation', body, signal),
          simulate<{ scenarios: Scenario[] }>('scenarios', body, signal),
        ])
        if (!controller.signal.aborted) setResult({ body, refresh, outcome: { recommendation, scenarios } })
      } catch (error) {
        if (!controller.signal.aborted) setResult({
          body, refresh, outcome: {
            error: signal.aborted ? 'The simulation timed out. Try again.' :
              error instanceof Error ? error.message : 'Simulation failed.',
          },
        })
      }
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [body, refresh])

  const current = requestChanged ? undefined : result.outcome

  return <div className="inventory-workbench">
    <Panel title="Simulation assumptions" subtitle="All stock, supplier, and cost inputs are hypothetical. Results update as you type."
      className="inventory-inputs"
      action={<StatusBadge tone="warning">Synthetic inputs</StatusBadge>}>
      <fieldset className="planning-assumptions" aria-label="Synthetic inventory and supplier inputs">
        {fields.map(([key, label, min, max, step], index) => <label key={key}>{label}
          <input type="number" value={values[index]} min={min} max={max} step={step}
            onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
        </label>)}
      </fieldset>
      <p className="planning-muted planning-caption">Lead time sets the demand window. Service level sets the safety buffer. Stock and budget determine how much the simulator suggests buying.</p>
      <button type="button" className="planning-reset" disabled={Object.keys(draft).length === 0} onClick={() => setDraft({})}>
        Reset assumptions
      </button>
      {!valid && <p className="planning-caption planning-warning-value" role="status">Enter values in the allowed ranges. For lead time use 1–28 days. For service level use 50–99.9%.</p>}
    </Panel>
    <div className="inventory-outcomes">
      {valid && !current && <LoadingState label="Calculating simulated outcomes" />}
      {current && ('error' in current
        ? <ErrorState service="Replenishment simulation" message={current.error} retry={() => setRefresh(value => value + 1)} />
        : <Outcome recommendation={current.recommendation} scenarios={current.scenarios} assumptions={assumptions} currencyCode={defaults.currency} />)}
    </div>
  </div>
}

function ForecastPlanning({ results, product, selectProduct }: {
  results: Products; product: string; selectProduct: (code: string) => void;
}) {
  const [refresh, setRefresh] = useState(0)
  const defaults = useApi<Defaults>('/api/inventory/assumptions', refresh)
  const available = results.products.some(item => item.product_id === product)
  return <>
    <Panel title="Forecast-based inventory planning" className="inventory-selection"
      subtitle="The simulator uses saved forecasts and hypothetical inputs. Report dates filter historical sales."
      action={<label>Forecast product <select value={available ? product : ''}
        onChange={event => selectProduct(event.target.value)}>
        {!available && <option disabled value="">Choose a product with a forecast</option>}
        {results.products.map(item => <option key={item.product_id} value={item.product_id}>
          {item.product_id}{item.description && ' · ' + item.description}
        </option>)}
      </select></label>}>{null}</Panel>
    {!available && <EmptyState title={'No prepared forecast for ' + product}
      description="The sales catalog includes more products than the prepared forecast run. Select a forecast product to simulate replenishment." />}
    {available && defaults.status === 'loading' && <LoadingState label="Loading simulation assumptions" />}
    {available && defaults.status === 'error' && <ErrorState service="Inventory assumptions" message={defaults.message} retry={() => setRefresh(value => value + 1)} />}
    {available && defaults.status === 'ready' && results.run &&
      <Planner defaults={defaults.data} runId={results.run.id} product={product} />}
  </>
}

export function InventoryAnalysis({ range }: { range: DateRange }) {
  const [selected, setSelected] = useState('')
  const [refresh, setRefresh] = useState(0)
  const results = useApi<Products>('/api/forecast/results', refresh)
  const product = selected || (results.status === 'ready' ? results.data.products[0]?.product_id : undefined)
  return <div className="inventory-analysis"><InventoryPanel range={range} selectedProduct={product} onProductChange={setSelected}>
    {results.status === 'loading' && <LoadingState label="Loading inventory forecast catalog" />}
    {results.status === 'error' && <ErrorState service="Inventory forecast catalog" message={results.message} retry={() => setRefresh(value => value + 1)} />}
    {results.status === 'ready' && (results.data.run && product && results.data.products.length > 0
      ? <ForecastPlanning key={results.data.run.id} results={results.data} product={product} selectProduct={setSelected} />
      : <EmptyState title="No forecast available for replenishment"
        description="The planner needs a saved demand forecast. After a completed training run stores predictions, the product catalog appears here." />)}
  </InventoryPanel></div>
}
