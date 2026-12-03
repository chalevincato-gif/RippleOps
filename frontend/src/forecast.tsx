import { useEffect, useState } from 'react'
import { useApi } from './useApi'

const base = '/api/forecast'
type Run = { id: number; model: string | null; status: string; finished_at: string | null; error: string | null;
  details: { horizon: number; training_end?: string; revenue_coverage?: number | null } }
type Results = { run: Run | null; products: { product_id: string; description: string | null }[] }
type Point = { date: string; y: number | null; predicted: number | null; lower?: number | null; upper?: number | null }
type Series = { run: Run; history: Point[]; validation: Point[]; future: Point[]; segment?: string | null; model?: string | null; available_models?: string[] }
type Metric = { model: string; mae: number; rmse: number; wape: number | null; bias: number; mase: number | null; cutoff?: string;
  products: number; predictions: number; training_seconds?: number; unique_id?: string; segment?: string; horizon?: number | string; frequency?: number | string; volume?: number | string; lead_week?: number | null }
type Metrics = { run: Run | null; overall: Metric[]; windows: Metric[]; products: Metric[]; product_ids?: string[]; failures?: Record<string, string> }

type Diagnostics = { metrics?: Metric[]; segment?: string | null; zero_frequency?: number | null; adi?: number | null; cv2?: number | null }
type ComparisonData = {
  weekly: Metric[]; horizons: Metric[]; segments: Metric[]; frequency?: Metric[]; volume?: Metric[];
  intervals: { model: string; coverage: number; mean_width: number | null; predictions: number; level?: number }[];
  policy: Record<string, string>; policy_backtest?: Metric | null; global_backtest?: Metric | null
}

function DemandTable({ title, points, actual, predicted }: { title: string; points: Point[]; actual?: boolean; predicted?: boolean }) {
  const maximum = Math.max(1, ...points.map(point => Math.max(point.y ?? 0, point.predicted ?? 0, point.upper ?? 0)))
  const position = (value: number, index: number) =>
    `${10 + index * 680 / Math.max(1, points.length - 1)},${110 - value * 100 / maximum}`
  const line = (key: 'y' | 'predicted') => points.map((point, index) => position(point[key] ?? 0, index)).join(' ')
  const bounded = predicted && points.length > 0 && points.every(point => point.lower != null && point.upper != null)
  const band = bounded ? [
    ...points.map((point, index) => position(point.upper!, index)),
    ...points.map((point, index) => position(point.lower!, index)).reverse(),
  ].join(' ') : undefined
  return <section className="panel"><h2>{title}</h2>
    <svg width="100%" viewBox="0 0 700 120" role="img" aria-label={title + ' chart'}>
      {band && <polygon points={band} fill="#a84b00" opacity="0.16" />}
      {actual && <polyline points={line('y')} fill="none" stroke="currentColor" strokeWidth="2" />}
      {predicted && <polyline points={line('predicted')} fill="none" stroke="#a84b00" strokeWidth="2" strokeDasharray="5 3" />}
    </svg>
    <p>{actual && 'Solid line shows actual units. '}{predicted && 'Dashed line shows predicted units.'} {bounded && 'Shading shows the prediction interval.'}</p>
    <details><summary>View daily values</summary><div className="table-wrap">
    <table aria-label={title}><thead><tr><th>Date</th>{actual && <th>Actual units</th>}{predicted && <th>Predicted units</th>}{bounded && <><th>Lower bound</th><th>Upper bound</th></>}</tr></thead>
      <tbody>{points.map(point => <tr key={point.date}><td>{point.date}</td>{actual && <td>{point.y}</td>}{predicted && <td>{point.predicted?.toFixed(1)}</td>}{bounded && <><td>{number(point.lower)}</td><td>{number(point.upper)}</td></>}</tr>)}</tbody>
    </table>
  </div></details></section>
}

function ProductForecast({ run, product }: { run: Run; product: string }) {
  const [model, setModel] = useState('')
  const [options, setOptions] = useState<string[]>([])
  const url = base + '/products/' + encodeURIComponent(product) + '?run_id=' + run.id
  const series = useApi<Series>(url + (model ? '&model=' + encodeURIComponent(model) : ''))
  useEffect(() => {
    if (series.status === 'ready' && series.data.available_models) setOptions(series.data.available_models)
  }, [series])
  return <>
    {options.length > 0 && <section className="panel"><label>Forecast model <select value={model}
      onChange={event => setModel(event.target.value)}>
      <option value="">Selected model</option>
      {options.map(name => <option key={name} value={name}>{name}</option>)}
    </select></label>
    {series.status === 'ready' && <p>{series.data.model ?? run.model}{series.data.segment && ' ? ' + series.data.segment + ' demand'}</p>}
    </section>}
    {series.status === 'loading' && <p role="status">Loading product forecast...</p>}
    {series.status === 'error' && <p role="alert">{series.message}</p>}
    {series.status === 'ready' && <>
    <DemandTable title="Historical demand" points={series.data.history} actual />
    <DemandTable title="Backtest actual versus predicted demand" points={series.data.validation} actual predicted />
    <DemandTable title={run.details.horizon + '-day forecast'} points={series.data.future} predicted />
    </>}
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
      <p>{run.model} Â· {run.details.horizon} days Â· Trained {run.finished_at?.slice(0, 10)}
        {run.details.training_end && ' using sales through ' + run.details.training_end}</p>
    </section>
    <ProductForecast key={run.id + '/' + product} run={run} product={product} />
  </>
}

const number = (value?: number | null) => value == null ? 'â€”' : value.toFixed(2)

function Comparison({ title, rows, windows, group }: {
  title: string; rows: Metric[]; windows?: boolean; group?: 'segment' | 'horizon' | 'frequency' | 'volume' | 'lead_week'
}) {
  return <section className="panel"><h2>{title}</h2><div className="table-wrap"><table aria-label={title}>
    <thead><tr><th>Model</th>{group && <th>{group === 'lead_week' ? 'Lead week' : group}</th>}{windows && <th>Training cutoff</th>}<th>MAE</th><th>RMSE</th><th>WAPE</th><th>Bias</th><th>MASE</th><th>Products</th><th>Predictions</th><th>Fit time (s)</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.model + (row.cutoff ?? '') + (group ? row[group] : '')}><td>{row.model}</td>{group && <td>{row[group]}</td>}{windows && <td>{row.cutoff}</td>}<td>{number(row.mae)}</td><td>{number(row.rmse)}</td><td>{row.wape == null ? 'â€”' : number(row.wape * 100) + '%'}</td><td>{number(row.bias)}</td><td>{number(row.mase)}</td><td>{row.products}</td><td>{row.predictions}</td><td>{number(row.training_seconds)}</td></tr>)}</tbody>
  </table></div></section>
}

function EvaluationDiagnostics({ run }: { run: Run }) {
  const report = useApi<ComparisonData>(base + '/comparison?run_id=' + run.id)
  const summary = useApi<{ segments: { segment: string; products: number; zero_frequency: number | null; training_units: number | null }[] }>(
    base + '/segments?run_id=' + run.id)
  if (report.status === 'loading') return <p role="status">Loading forecast diagnostics?</p>
  if (report.status === 'error') return <p role="alert">{report.message}</p>
  const data = report.data
  return <>
    {summary.status === 'ready' && !!summary.data.segments?.length && <section className="panel">
      <h2>Demand segment summary</h2>
      <div className="table-wrap"><table aria-label="Demand segment summary">
        <thead><tr><th>Segment</th><th>Products</th><th>Zero-demand days</th><th>Training units</th></tr></thead>
        <tbody>{summary.data.segments.map(row => <tr key={row.segment}><td>{row.segment}</td><td>{row.products}</td>
          <td>{row.zero_frequency == null ? '?' : number(row.zero_frequency * 100) + '%'}</td>
          <td>{number(row.training_units)}</td></tr>)}</tbody>
      </table></div>
    </section>}
    {!!data.weekly?.length && <Comparison title="Weekly demand evaluation" rows={data.weekly}
      group={data.weekly.some(row => row.lead_week != null) ? 'lead_week' : undefined} />}
    {data.policy_backtest && data.global_backtest && <Comparison title="Matched policy and global benchmark"
      rows={[{ ...data.policy_backtest, model: 'Segment policy' }, { ...data.global_backtest, model: 'Global model' }]} />}
    {!!data.segments?.length && <Comparison title="Daily performance by demand segment" rows={data.segments} group="segment" />}
    {!!data.horizons?.length && <Comparison title="Daily performance by forecast horizon" rows={data.horizons} group="horizon" />}
    {!!data.frequency?.length && <Comparison title="Performance by demand frequency" rows={data.frequency} group="frequency" />}
    {!!data.volume?.length && <Comparison title="Performance by sales volume" rows={data.volume} group="volume" />}
    {!!Object.keys(data.policy ?? {}).length && <section className="panel"><h2>Selected models by demand segment</h2>
      <dl>{Object.entries(data.policy).map(([segment, model]) => <div key={segment}><dt>{segment}</dt><dd>{model}</dd></div>)}</dl>
    </section>}
    {!!data.intervals?.length && <section className="panel"><h2>Prediction interval evaluation</h2><div className="table-wrap">
      <table aria-label="Prediction interval evaluation"><thead><tr><th>Model</th><th>Target coverage</th>
        <th>Held-out coverage</th><th>Mean width (units)</th><th>Predictions</th></tr></thead>
        <tbody>{data.intervals.map(row => <tr key={row.model}><td>{row.model}</td>
          <td>{row.level == null ? '?' : number(row.level <= 1 ? row.level * 100 : row.level) + '%'}</td>
          <td>{number(row.coverage * 100)}%</td><td>{number(row.mean_width)}</td><td>{row.predictions}</td>
        </tr>)}</tbody>
      </table>
    </div></section>}
  </>
}

function ProductDiagnostics({ run, product }: { run: Run; product: string }) {
  const info = useApi<Diagnostics>(base + '/products/' + encodeURIComponent(product) + '/diagnostics?run_id=' + run.id)
  if (info.status === 'loading') return <p role="status">Loading product diagnostics?</p>
  if (info.status === 'error') return <p role="alert">{info.message}</p>
  const { segment, zero_frequency, adi, cv2 } = info.data
  if (!segment) return null
  return <><section className="panel"><h2>Product demand profile</h2>
    <dl className="metrics">
      <div><dt>Demand segment</dt><dd>{segment}</dd></div>
      <div><dt>Zero-demand days</dt><dd>{zero_frequency == null ? '?' : number(zero_frequency * 100) + '%'}</dd></div>
      <div><dt>Average demand interval</dt><dd>{number(adi)} days</dd></div>
      <div><dt>Squared coefficient of variation</dt><dd>{number(cv2)}</dd></div>
    </dl>
  </section>
    {!!info.data.metrics?.length && <Comparison title="Product metrics" rows={info.data.metrics} />}
  </>
}

export function EvaluationPanel() {
  const [refresh, setRefresh] = useState(0)
  const [starting, setStarting] = useState(false)
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [product, setProduct] = useState('')
  const [cohort, setCohort] = useState(100)
  const [selectedRun, setSelectedRun] = useState('')
  const runs = useApi<Run[]>(base + '/models?limit=20', refresh)
  const metrics = useApi<Metrics>(base + '/metrics?include_products=false' + (selectedRun ? '&run_id=' + selectedRun : ''), refresh)
  const completed = runs.status === 'ready' ? runs.data.filter(run => run.status === 'completed') : []
  const capabilities = useApi<{ mode: 'demo' | 'development'; administrative_actions: boolean; admin_token_required: boolean }>('/api/capabilities')
  const access = capabilities.status === 'ready' ? capabilities.data : undefined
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
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (access?.admin_token_required) headers.set('Authorization', 'Bearer ' + token.trim())
      const response = await fetch(base + '/train', {
        method: 'POST', headers, body: JSON.stringify({ limit: cohort }), signal: AbortSignal.timeout(30000),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(typeof body.detail === 'string' ? body.detail : 'Could not start training.')
      }
      setToken('')
      setRefresh(value => value + 1)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not start training.')
    } finally {
      setStarting(false)
    }
  }
  return <>
    <section className="panel">
      {access?.administrative_actions ? <>
      <label>Training product limit <select value={cohort} onChange={event => setCohort(Number(event.target.value))}>
        <option value={100}>100 products</option><option value={500}>500 products</option>
      </select></label>{' '}
      {access.admin_token_required && <label>Admin token <input type="password" value={token}
        autoComplete="off" onChange={event => setToken(event.target.value)} /></label>}
      <button onClick={train} disabled={starting || running || runs.status === 'loading' ||
        (access.admin_token_required && !token.trim())}>Train model</button>
      </> : access?.mode === 'demo' ? <p>Read-only demo. Browse prepared model runs below.</p> :
        <p>{access ? 'Administrative training is disabled.' : 'Training controls are unavailable.'}</p>}
      {(starting || running) && <p role="status">Training forecasting models...</p>}
      {(error || latest?.error || runs.status === 'error') && <p role="alert">{error || latest?.error || (runs.status === 'error' && runs.message)}</p>}
    </section>
    {completed.length > 1 && <section className="panel"><label>Evaluation run <select value={selectedRun}
      onChange={event => { setSelectedRun(event.target.value); setProduct('') }}>
      <option value="">Latest completed run</option>
      {completed.map(run => <option key={run.id} value={run.id}>Run {run.id} ? {run.model}</option>)}
    </select></label></section>}
    {metrics.status === 'loading' && <p role="status">Loading evaluation results...</p>}
    {metrics.status === 'error' && <p role="alert">{metrics.message}</p>}
    {metrics.status === 'ready' && (metrics.data.run ? <>
      <p>Best-performing model <strong>{metrics.data.run.model}</strong></p>
      {metrics.data.run.details.revenue_coverage != null && <p>
        Training-period revenue covered Â· {number(metrics.data.run.details.revenue_coverage * 100)}%
      </p>}
      {Object.entries(metrics.data.failures ?? {}).map(([model, failure]) =>
        <p key={model} role="status">{model} encountered a training error ({failure}).</p>)}
      <Comparison title="Model comparison" rows={metrics.data.overall} />
      <EvaluationDiagnostics run={metrics.data.run} />
      <Comparison title="Evaluation windows" rows={metrics.data.windows} windows />
      <section className="panel"><label>Product evaluation <select value={product} onChange={event => setProduct(event.target.value)}>
        <option value="">Select a product</option>
        {(metrics.data.product_ids ?? Array.from(new Set(metrics.data.products.map(row => row.unique_id)))).map(code =>
          <option key={code} value={code}>{code}</option>)}
      </select></label></section>
      {product && <>
        <ProductDiagnostics run={metrics.data.run} product={product} />
      </>}
    </> : <p className="panel empty">No evaluation runs yet. Metrics will appear after models are evaluated.</p>)}
  </>
}
