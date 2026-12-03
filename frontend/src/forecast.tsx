import { useEffect, useState } from 'react'
import { useApi } from './useApi'

const base = '/api/forecast'
type Run = { id: number; model: string | null; status: string; finished_at: string | null; error: string | null;
  details: { horizon: number; training_end?: string; revenue_coverage?: number | null } }
type Results = { run: Run | null; products: { product_id: string; description: string | null }[] }
type Point = { date: string; y: number | null; predicted: number | null }
type Series = { run: Run; history: Point[]; validation: Point[]; future: Point[] }
type Metric = { model: string; mae: number; rmse: number; wape: number | null; bias: number; mase: number | null; cutoff?: string;
  products: number; predictions: number; training_seconds?: number; unique_id?: string }
type Metrics = { run: Run | null; overall: Metric[]; windows: Metric[]; products: Metric[]; failures?: Record<string, string> }

function DemandTable({ title, points, actual, predicted }: { title: string; points: Point[]; actual?: boolean; predicted?: boolean }) {
  const maximum = Math.max(1, ...points.map(point => Math.max(point.y ?? 0, point.predicted ?? 0)))
  const line = (key: 'y' | 'predicted') => points.map((point, index) =>
    `${10 + index * 680 / Math.max(1, points.length - 1)},${110 - (point[key] ?? 0) * 100 / maximum}`).join(' ')
  return <section className="panel"><h2>{title}</h2>
    <svg width="100%" viewBox="0 0 700 120" role="img" aria-label={title + ' chart'}>
      {actual && <polyline points={line('y')} fill="none" stroke="currentColor" strokeWidth="2" />}
      {predicted && <polyline points={line('predicted')} fill="none" stroke="#a84b00" strokeWidth="2" strokeDasharray="5 3" />}
    </svg>
    <p>{actual && 'Solid line shows actual units. '}{predicted && 'Dashed line shows predicted units.'}</p>
    <details><summary>View daily values</summary><div className="table-wrap">
    <table aria-label={title}><thead><tr><th>Date</th>{actual && <th>Actual units</th>}{predicted && <th>Predicted units</th>}</tr></thead>
      <tbody>{points.map(point => <tr key={point.date}><td>{point.date}</td>{actual && <td>{point.y}</td>}{predicted && <td>{point.predicted?.toFixed(1)}</td>}</tr>)}</tbody>
    </table>
  </div></details></section>
}

function ProductForecast({ run, product }: { run: Run; product: string }) {
  const series = useApi<Series>(base + '/products/' + encodeURIComponent(product) + '?run_id=' + run.id)
  if (series.status === 'loading') return <p role="status">Loading product forecast...</p>
  if (series.status === 'error') return <p role="alert">{series.message}</p>
  const { history, validation, future } = series.data
  return <>
    <DemandTable title="Historical demand" points={history} actual />
    <DemandTable title="Backtest actual versus predicted demand" points={validation} actual predicted />
    <DemandTable title={run.details.horizon + '-day forecast'} points={future} predicted />
  </>
}

export function ForecastPanel() {
  const result = useApi<Results>(base + '/results')
  const [selected, setSelected] = useState('')
  if (result.status === 'loading') return <p role="status">Loading forecasts...</p>
  if (result.status === 'error') return <p role="alert">{result.message}</p>
  const { run, products } = result.data
  if (!run || !products.length) return <p className="panel empty">No demand forecast is available yet.</p>
  const product = products.some(item => item.product_id === selected) ? selected : products[0].product_id
  return <>
    <section className="panel">
      <label>Product <select value={product} onChange={event => setSelected(event.target.value)}>
        {products.map(item => <option key={item.product_id} value={item.product_id}>{item.product_id} {item.description}</option>)}
      </select></label>
      <p>{run.model} · {run.details.horizon} days · Trained {run.finished_at?.slice(0, 10)}
        {run.details.training_end && ' using sales through ' + run.details.training_end}</p>
    </section>
    <ProductForecast run={run} product={product} />
  </>
}

const number = (value?: number | null) => value == null ? '—' : value.toFixed(2)

function Comparison({ title, rows, windows }: { title: string; rows: Metric[]; windows?: boolean }) {
  return <section className="panel"><h2>{title}</h2><div className="table-wrap"><table aria-label={title}>
    <thead><tr><th>Model</th>{windows && <th>Training cutoff</th>}<th>MAE</th><th>RMSE</th><th>WAPE</th><th>Bias</th><th>MASE</th><th>Products</th><th>Predictions</th><th>Fit time (s)</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.model + (row.cutoff ?? '')}><td>{row.model}</td>{windows && <td>{row.cutoff}</td>}<td>{number(row.mae)}</td><td>{number(row.rmse)}</td><td>{row.wape == null ? '—' : number(row.wape * 100) + '%'}</td><td>{number(row.bias)}</td><td>{number(row.mase)}</td><td>{row.products}</td><td>{row.predictions}</td><td>{number(row.training_seconds)}</td></tr>)}</tbody>
  </table></div></section>
}

export function EvaluationPanel() {
  const [refresh, setRefresh] = useState(0)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [product, setProduct] = useState('')
  const runs = useApi<Run[]>(base + '/models?limit=1', refresh)
  const metrics = useApi<Metrics>(base + '/metrics', refresh)
  const latest = runs.status === 'ready' ? runs.data[0] : undefined
  const running = latest?.status === 'running'
  useEffect(() => {
    if (!running) return
    const timer = window.setTimeout(() => setRefresh(value => value + 1), 3000)
    return () => window.clearTimeout(timer)
  }, [running, refresh])
  async function train() {
    setStarting(true)
    setError('')
    try {
      const response = await fetch(base + '/train', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(typeof body.detail === 'string' ? body.detail : 'Could not start training.')
      }
      setRefresh(value => value + 1)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not start training.')
    } finally {
      setStarting(false)
    }
  }
  return <>
    <section className="panel">
      <button onClick={train} disabled={starting || running || runs.status === 'loading'}>Train model</button>
      {(starting || running) && <p role="status">Training forecasting models...</p>}
      {(error || latest?.error || runs.status === 'error') && <p role="alert">{error || latest?.error || (runs.status === 'error' && runs.message)}</p>}
    </section>
    {metrics.status === 'loading' && <p role="status">Loading evaluation results...</p>}
    {metrics.status === 'error' && <p role="alert">{metrics.message}</p>}
    {metrics.status === 'ready' && (metrics.data.run ? <>
      <p>Best-performing model <strong>{metrics.data.run.model}</strong></p>
      {metrics.data.run.details.revenue_coverage != null && <p>
        Training-period revenue covered · {number(metrics.data.run.details.revenue_coverage * 100)}%
      </p>}
      {Object.entries(metrics.data.failures ?? {}).map(([model, failure]) =>
        <p key={model} role="status">{model} encountered a training error ({failure}).</p>)}
      <Comparison title="Model comparison" rows={metrics.data.overall} />
      <Comparison title="Evaluation windows" rows={metrics.data.windows} windows />
      <section className="panel"><label>Product evaluation <select value={product} onChange={event => setProduct(event.target.value)}>
        <option value="">Select a product</option>
        {Array.from(new Set(metrics.data.products.map(row => row.unique_id))).map(code =>
          <option key={code} value={code}>{code}</option>)}
      </select></label></section>
      {product && <Comparison title="Product metrics" rows={metrics.data.products.filter(row => row.unique_id === product)} />}
    </> : <p className="panel empty">No evaluation runs yet. Metrics will appear after models are evaluated.</p>)}
  </>
}
