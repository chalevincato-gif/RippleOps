import { useEffect, useState } from 'react'
import { EmptyState, ErrorState, LoadingState, MetricCard, Panel, StatusBadge } from './ui'
import { useApi } from './useApi'
import './planning.css'

const base = '/api/forecast'
type Run = {
  id: number; model: string | null; status: string; finished_at: string | null; error: string | null;
  details: {
    horizon: number; training_start?: string; training_end?: string; revenue_coverage?: number | null;
    interval_level?: number; products?: number; validation_ranges?: { start: string; end: string }[];
  };
}
type Results = { run: Run | null; products: { product_id: string; description: string | null }[] }
type Point = { date: string; y: number | null; predicted: number | null; lower?: number | null; upper?: number | null }
type Series = { run: Run; history: Point[]; validation: Point[]; future: Point[]; segment?: string | null; model?: string | null; available_models?: string[] }
type Metric = {
  model: string; mae: number; rmse: number; wape: number | null; bias: number; mase: number | null; cutoff?: string;
  products: number; predictions: number; training_seconds?: number; unique_id?: string; segment?: string;
  horizon?: number; frequency?: string; volume?: string; lead_week?: number | null;
}
type Metrics = { run: Run | null; overall: Metric[]; windows: Metric[]; products: Metric[]; product_ids?: string[]; failures?: Record<string, string> }
type Diagnostics = { metrics?: Metric[]; segment?: string | null; zero_frequency?: number | null; adi?: number | null; cv2?: number | null }
type ComparisonData = {
  weekly: Metric[]; horizons: Metric[]; segments: Metric[]; frequency?: Metric[]; volume?: Metric[];
  intervals: { model: string; coverage: number; mean_width: number | null; predictions: number; level?: number }[];
  policy: Record<string, string>; policy_backtest?: Metric | null; global_backtest?: Metric | null;
}
type Capabilities = { mode: 'demo' | 'development'; administrative_actions: boolean; admin_token_required: boolean }

const count = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 })
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const number = (value?: number | null) => value == null ? '—' : value.toFixed(2)
const percent = (value?: number | null) => value == null ? '—' : number(value * 100) + '%'

function dateLabel(value?: string | null) {
  return value ? dateFormat.format(new Date(value.slice(0, 10) + 'T00:00:00Z')) : '—'
}

function spanDates(points: Point[]) {
  if (!points.length) return 'Dates unavailable'
  if (points.length === 1) return dateLabel(points[0].date)
  return dateLabel(points[0].date) + ' – ' + dateLabel(points.at(-1)?.date)
}

function DemandChart({ label, points, boundary, predictedLabel = 'Predicted demand' }: {
  label: string; points: Point[]; boundary?: number; predictedLabel?: string
}) {
  const [hover, setHover] = useState<number>()
  const hasActual = points.some(point => point.y != null)
  const hasPrediction = points.some(point => point.predicted != null)
  const bounded = points.some(point => point.lower != null && point.upper != null)
  if (!hasActual && !hasPrediction) return <EmptyState title="No daily values available"
    description="Daily observations or model predictions are missing for this product and period." />

  const minimum = 0
  const max = Math.max(1, ...points.map(point => Math.max(point.y ?? 0, point.predicted ?? 0, point.upper ?? 0)))
  const power = 10 ** Math.floor(Math.log10(max))
  const tickInterval = max <= 2 * power ? power / 2 : max <= 5 * power ? power : power * 2.5
  const maximum = Math.ceil(max / tickInterval) * tickInterval
  const ticks = Array.from({ length: Math.round(maximum / tickInterval) + 1 }, (_, index) => maximum - index * tickInterval)
  const last = points.length - 1
  const x = (index: number) => last === 0 ? 500 : index * 1000 / last
  const y = (value: number) => 100 - ((value - minimum) / (maximum - minimum)) * 100
  const position = (value: number, index: number) => x(index) + ',' + y(value)
  const marker = boundary != null && boundary > 0 && boundary <= last ? (x(boundary - 1) + x(boundary)) / 2 : undefined
  const bands: { index: number; lower: number; upper: number }[][] = []
  points.forEach((point, index) => {
    if (point.lower == null || point.upper == null) return
    const prior = bands.at(-1)
    const coordinate = { index, lower: point.lower, upper: point.upper }
    if (prior?.at(-1)?.index === index - 1) prior.push(coordinate)
    else bands.push([coordinate])
  })
  function line(key: 'y' | 'predicted') {
    let penDown = false
    return points.map((point, index) => {
      const value = point[key]
      if (value == null) {
        penDown = false
        return ''
      }
      const command = penDown ? 'L' : 'M'
      penDown = true
      return command + position(value, index)
    }).join(' ')
  }
  const dateIndices = Array.from(new Set([0, Math.round(last / 3), Math.round(last * 2 / 3), last]))
  const active = hover == null ? undefined : points[hover]

  return <div className="demand-chart">
    <div className="planning-chart-header">
      <span>Units per day</span>
      <ul className="planning-legend" aria-label="Chart legend">
        {hasActual && <li><span className="planning-key actual" />Actual demand</li>}
        {hasPrediction && <li><span className="planning-key predicted" />{predictedLabel}</li>}
        {bounded && <li><span className="planning-key interval" />Prediction interval</li>}
      </ul>
    </div>
    <div className="planning-plot-layout">
      <div className="planning-y-axis" aria-hidden="true">
        {ticks.map(tick => <span key={tick}>{count.format(tick)}</span>)}
      </div>
      <div className="planning-plot-body">
        <div className="planning-plot" onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect()
          if (bounds.width > 0) {
            const index = Math.round((event.clientX - bounds.left) / bounds.width * last)
            setHover(Math.max(0, Math.min(last, index)))
          }
        }} onPointerLeave={() => setHover(undefined)}>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={label + ' chart'}>
            {marker != null && <rect x={marker} y="0" width={1000 - marker} height="100" className="forecast-zone" />}
            {ticks.map(tick => <line key={tick} x1="0" x2="1000" y1={y(tick)} y2={y(tick)} className="planning-gridline" />)}
            {bands.map(band => <polygon key={band[0].index} points={[
              ...band.map(point => position(point.upper, point.index)),
              ...band.slice().reverse().map(point => position(point.lower, point.index)),
            ].join(' ')} className="forecast-band" />)}
            {marker != null && <line x1={marker} x2={marker} y1="0" y2="100" className="forecast-divider" />}
            {hasActual && <path d={line('y')} className="planning-series actual" />}
            {hasPrediction && <path d={line('predicted')} className="planning-series predicted" />}
            {points.length === 1 && (['y', 'predicted'] as const).map(key => points[0][key] != null &&
              <line key={key} x1="493" x2="507" y1={y(points[0][key])} y2={y(points[0][key])}
                className={'planning-series ' + (key === 'y' ? 'actual' : 'predicted')} />)}
            {hover != null && active && <line x1={x(hover)} x2={x(hover)} y1="0" y2="100" className="forecast-guide" />}
          </svg>
          {hover != null && active && <div className="planning-chart-tip" data-side={hover < last / 2 ? 'left' : 'right'}>
            <strong>{dateLabel(active.date)}</strong>
            {active.y != null && <span>Actual · {count.format(active.y)} units</span>}
            {active.predicted != null && <span>Predicted · {count.format(active.predicted)} units</span>}
            {active.lower != null && active.upper != null && <span>Interval · {count.format(active.lower)} – {count.format(active.upper)} units</span>}
          </div>}
        </div>
        <div className="planning-x-axis" aria-hidden="true">
          {dateIndices.map(index => <span key={index}>{shortDate.format(new Date(points[index].date + 'T00:00:00Z'))}</span>)}
        </div>
      </div>
    </div>
  </div>
}

function DailyValues({ label, points, actual, predicted }: { label: string; points: Point[]; actual?: boolean; predicted?: boolean }) {
  if (!points.length) return null
  const bounded = predicted && points.some(point => point.lower != null && point.upper != null)
  return <details className="planning-details">
    <summary>{label}</summary>
    <div className="table-wrap"><table aria-label={label}>
      <thead><tr><th scope="col">Date</th>{actual && <th scope="col">Actual units</th>}{predicted && <th scope="col">Predicted units</th>}
        {bounded && <><th scope="col">Lower bound</th><th scope="col">Upper bound</th></>}</tr></thead>
      <tbody>{points.map((point, index) => <tr key={point.date + index}><th scope="row">{point.date}</th>
        {actual && <td>{point.y == null ? '—' : count.format(point.y)}</td>}{predicted && <td>{point.predicted == null ? '—' : count.format(point.predicted)}</td>}
        {bounded && <><td>{number(point.lower)}</td><td>{number(point.upper)}</td></>}
      </tr>)}</tbody>
    </table></div>
  </details>
}

function ProductForecast({ run, product, products, selectProduct }: {
  run: Run; product: string; products: Results['products']; selectProduct: (product: string) => void;
}) {
  const [model, setModel] = useState('')
  const [options, setOptions] = useState<string[]>([])
  const [refresh, setRefresh] = useState(0)
  const url = base + '/products/' + encodeURIComponent(product) + '?run_id=' + run.id
  const series = useApi<Series>(url + (model ? '&model=' + encodeURIComponent(model) : ''), refresh)
  useEffect(() => {
    if (series.status === 'ready' && series.data.available_models) setOptions(series.data.available_models)
  }, [series])
  const data = series.status === 'ready' ? series.data : undefined
  const level = run.details.interval_level
  const availableBounds = data?.future.some(point => point.lower != null && point.upper != null)

  return <>
    <Panel title="Forecast settings" subtitle="Choose a product from the prepared forecast run." className="planning-controls">
      <div className="planning-selectors">
        <label>Product <select value={product} onChange={event => {
          setModel('')
          setOptions([])
          selectProduct(event.target.value)
        }}>
          {products.map(item => <option key={item.product_id} value={item.product_id}>
            {item.product_id}{item.description && ' · ' + item.description}
          </option>)}
        </select></label>
        {options.length > 0 && <label>Forecast model <select value={model} onChange={event => setModel(event.target.value)}>
          <option value="">Selected model</option>
          {options.map(name => <option key={name} value={name}>{name}</option>)}
        </select></label>}
      </div>
    </Panel>
    {series.status === 'loading' && <LoadingState label="Loading product forecast" />}
    {series.status === 'error' && <ErrorState service="Product forecast" message={series.message} retry={() => setRefresh(value => value + 1)} />}
    {data && <>
      <dl className="metrics planning-metrics">
        <MetricCard label={model ? 'Viewing model' : 'Selected model'} value={data.model ?? run.model ?? '—'}
          note={data.segment ? data.segment + ' demand' : undefined}
          description="The model displayed for this product. The saved run may use a different model for each demand segment." />
        <MetricCard label="Forecast horizon" value={run.details.horizon + ' days'}
          note={spanDates(data.future)} description="The number of days predicted after the final day in the historical dataset." />
        <MetricCard label="Last trained" value={dateLabel(run.finished_at)} note={run.details.training_end && 'Sales through ' + dateLabel(run.details.training_end)}
          description="When the model was fit. Predictions start after the last sales date, independent of the training date." />
      </dl>
      <Panel title={run.details.horizon + '-day forecast'} subtitle={'Historical demand · ' + spanDates(data.history)}
        action={<StatusBadge tone="info">Historical dataset</StatusBadge>}>
        <DemandChart label="Historical and future daily demand" points={[...data.history, ...data.future]} boundary={data.history.length} />
        <div className="planning-callout">
          <strong>Forecast period · {spanDates(data.future)}</strong>
          <p>{availableBounds ? (level == null ? 'The shaded prediction interval shows a likely range of daily demand. ' :
            'The shaded ' + percent(level <= 1 ? level : level / 100).replace('.00', '') + ' prediction interval shows a likely range of daily demand. ')
            + 'Actual demand can fall outside this range.' :
            'This model run has no prediction bounds for the displayed product.'}</p>
        </div>
        <DailyValues label="View forecast values" points={data.future} predicted />
        <DailyValues label="View historical observations" points={data.history} actual />
      </Panel>
      <Panel title="Backtest actual versus predicted demand" subtitle={spanDates(data.validation)}>
        <DemandChart label="Backtest actual versus predicted demand" points={data.validation} predictedLabel="Backtest prediction" />
        <DailyValues label="View backtest values" points={data.validation} actual predicted />
      </Panel>
    </>}
  </>
}

export function ForecastPanel() {
  const [selected, setSelected] = useState('')
  const [refresh, setRefresh] = useState(0)
  const result = useApi<Results>(base + '/results', refresh)
  if (result.status === 'loading') return <LoadingState label="Loading forecast catalog" />
  if (result.status === 'error') return <ErrorState service="Forecast catalog" message={result.message} retry={() => setRefresh(value => value + 1)} />
  const { run, products } = result.data
  if (!run || !products.length) return <EmptyState title="No demand forecast is available yet"
    description="Forecasts appear here after historical sales are imported and a model run successfully stores its predictions. The local demo loads predictions from the prepared database." />
  const product = products.some(item => item.product_id === selected) ? selected : products[0].product_id
  return <ProductForecast key={run.id} run={run} product={product} products={products} selectProduct={setSelected} />
}

const scoreColumns = [
  { key: 'mae', label: 'MAE', detail: 'Mean absolute error. The typical size of a forecast error in units.' },
  { key: 'rmse', label: 'RMSE', detail: 'Root mean squared error. Larger misses have a greater effect on this error in units.' },
  { key: 'wape', label: 'WAPE', detail: 'Weighted absolute percentage error. Total absolute error divided by total observed demand.' },
  { key: 'mase', label: 'MASE', detail: 'Mean absolute scaled error. Below 1 means smaller errors than the seasonal naïve benchmark used for scaling.' },
  { key: 'bias', label: 'Bias', detail: 'Average forecast minus actual demand in units. Positive values indicate overforecasting.' },
] as const
type Group = 'segment' | 'horizon' | 'frequency' | 'volume' | 'lead_week'
const groupLabels: Record<Group, string> = {
  segment: 'Segment', horizon: 'Lead day', frequency: 'Demand frequency', volume: 'Sales volume', lead_week: 'Lead week',
}

function Comparison({ title, rows, windows, group, winner, subtitle }: {
  title: string; rows: Metric[]; windows?: boolean; group?: Group; winner?: string | null; subtitle?: string;
}) {
  return <Panel title={title} subtitle={subtitle}>
    {rows.length === 0 ? <EmptyState title="No scores recorded" description="The completed run has no metrics for this breakdown." /> :
      <div className="table-wrap planning-score-scroll" tabIndex={0} role="region" aria-label={title + ' results'}>
        <table aria-label={title} className="planning-score-table">
        <thead><tr><th scope="col">Model</th>{group && <th scope="col">{groupLabels[group]}</th>}
          {windows && <th scope="col">Training cutoff</th>}
          {scoreColumns.map(column => <th scope="col" key={column.key}>{column.label}</th>)}
          <th scope="col">Products</th><th scope="col">Predictions</th><th scope="col">Fit time (s)</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.model + (row.cutoff ?? '') + (group ? row[group] : '')} data-winner={winner === row.model}>
          <th scope="row">{row.model}{winner === row.model && <StatusBadge tone="success">Winner</StatusBadge>}</th>
          {group && <td>{row[group] ?? '—'}</td>}{windows && <td>{row.cutoff ?? '—'}</td>}
          {scoreColumns.map(column => <td key={column.key}>{column.key === 'wape' ? percent(row.wape) : number(row[column.key])}</td>)}
          <td>{count.format(row.products)}</td><td>{count.format(row.predictions)}</td><td>{number(row.training_seconds)}</td>
        </tr>)}</tbody>
      </table></div>}
  </Panel>
}

function SegmentSummary({ run }: { run: Run }) {
  const [refresh, setRefresh] = useState(0)
  const summary = useApi<{ segments: { segment: string; products: number; zero_frequency: number | null; training_units: number | null }[] }>(
    base + '/segments?run_id=' + run.id, refresh)
  if (summary.status === 'loading') return <LoadingState label="Loading demand segment summary" />
  if (summary.status === 'error') return <ErrorState service="Demand segment summary" message={summary.message}
    retry={() => setRefresh(value => value + 1)} />
  if (!summary.data.segments?.length) return null
  return <Panel title="Demand segment summary" subtitle="Products grouped by how often and how consistently they sell.">
    <div className="table-wrap"><table aria-label="Demand segment summary">
      <thead><tr><th scope="col">Segment</th><th scope="col">Products</th><th scope="col">Zero-demand days</th><th scope="col">Training units</th></tr></thead>
      <tbody>{summary.data.segments.map(row => <tr key={row.segment}><th scope="row">{row.segment}</th><td>{count.format(row.products)}</td>
        <td>{percent(row.zero_frequency)}</td><td>{row.training_units == null ? '—' : count.format(row.training_units)}</td>
      </tr>)}</tbody>
    </table></div>
  </Panel>
}

function EvaluationDiagnostics({ run }: { run: Run }) {
  const [refresh, setRefresh] = useState(0)
  const report = useApi<ComparisonData>(base + '/comparison?run_id=' + run.id, refresh)
  if (report.status === 'loading') return <LoadingState label="Loading forecast diagnostics" />
  if (report.status === 'error') return <ErrorState service="Forecast diagnostics" message={report.message}
    retry={() => setRefresh(value => value + 1)} />
  const data = report.data
  return <>
    {!!data.segments?.length && <Comparison title="Daily performance by demand segment" rows={data.segments} group="segment"
      subtitle="Compare model errors for products with similar demand patterns." />}
    <SegmentSummary run={run} />
    <Panel title="Additional model diagnostics" subtitle="Inspect alternative aggregations, model policy, and prediction intervals.">
      {!!data.weekly?.length && <details className="planning-diagnostics">
        <summary>Weekly demand evaluation</summary><Comparison title="Weekly demand evaluation" rows={data.weekly}
          group={data.weekly.some(row => row.lead_week != null) ? 'lead_week' : undefined} />
      </details>}
      {data.policy_backtest && data.global_backtest && <details className="planning-diagnostics">
        <summary>Segment policy and global benchmark</summary><Comparison title="Matched policy and global benchmark"
          rows={[{ ...data.policy_backtest, model: 'Segment policy' }, { ...data.global_backtest, model: 'Global model' }]} />
      </details>}
      {!!data.horizons?.length && <details className="planning-diagnostics">
        <summary>Performance by forecast lead day</summary><Comparison title="Daily performance by forecast horizon" rows={data.horizons} group="horizon" />
      </details>}
      {!!data.frequency?.length && <details className="planning-diagnostics">
        <summary>Performance by demand frequency</summary><Comparison title="Performance by demand frequency" rows={data.frequency} group="frequency" />
      </details>}
      {!!data.volume?.length && <details className="planning-diagnostics">
        <summary>Performance by sales volume</summary><Comparison title="Performance by sales volume" rows={data.volume} group="volume" />
      </details>}
      {!!Object.keys(data.policy ?? {}).length && <details className="planning-diagnostics">
        <summary>Selected models by demand segment</summary>
        <dl className="metrics planning-metrics">{Object.entries(data.policy).map(([segment, model]) =>
          <MetricCard key={segment} label={segment} value={model} />)}</dl>
      </details>}
      {!!data.intervals?.length && <details className="planning-diagnostics">
        <summary>Prediction interval evaluation</summary>
        <div className="table-wrap"><table aria-label="Prediction interval evaluation"><thead><tr><th scope="col">Model</th>
          <th scope="col">Target coverage</th><th scope="col">Held-out coverage</th>
          <th scope="col">Mean width (units)</th><th scope="col">Predictions</th></tr></thead>
          <tbody>{data.intervals.map(row => <tr key={row.model}><th scope="row">{row.model}</th>
            <td>{percent(row.level == null || row.level <= 1 ? row.level : row.level / 100)}</td>
            <td>{percent(row.coverage)}</td><td>{number(row.mean_width)}</td><td>{count.format(row.predictions)}</td></tr>)}
          </tbody>
        </table></div>
      </details>}
      {!data.weekly?.length && !data.policy_backtest && !data.horizons?.length && !data.frequency?.length &&
        !data.volume?.length && !data.intervals?.length && !Object.keys(data.policy ?? {}).length &&
        <EmptyState title="No additional diagnostics" description="This run contains only its stored comparison and window metrics." />}
    </Panel>
  </>
}

function ProductDiagnostics({ run, product }: { run: Run; product: string }) {
  const [refresh, setRefresh] = useState(0)
  const info = useApi<Diagnostics>(base + '/products/' + encodeURIComponent(product) + '/diagnostics?run_id=' + run.id, refresh)
  if (info.status === 'loading') return <LoadingState label="Loading product diagnostics" />
  if (info.status === 'error') return <ErrorState service="Product diagnostics" message={info.message} retry={() => setRefresh(value => value + 1)} />
  const { segment, zero_frequency, adi, cv2, metrics } = info.data
  if (!segment && !metrics?.length) return <EmptyState title="No product diagnostics" description="The run has no demand profile or evaluation metrics for this product." />
  return <>
    {segment && <dl className="metrics planning-metrics">
      <MetricCard label="Demand segment" value={segment} />
      <MetricCard label="Zero-demand days" value={percent(zero_frequency)} />
      <MetricCard label="Average demand interval" value={adi == null ? '—' : number(adi) + ' days'} />
      <MetricCard label="Squared coefficient of variation" value={number(cv2)}
        description="Variation in demand size on days when the product sells." />
    </dl>}
    {!!metrics?.length && <Comparison title="Product metrics" rows={metrics} />}
  </>
}

function EvaluationSummary({ data, run }: { data: Metrics; run: Run }) {
  const winner = data.overall.find(row => row.model === run.model)
  const products = run.details.products ?? winner?.products
  const windows = run.details.validation_ranges ?? []
  const windowCount = windows.length || new Set(data.windows.map(row => row.cutoff).filter(Boolean)).size
  return <>
    <dl className="metrics planning-metrics">
      <MetricCard label="Best-performing model" value={run.model ?? '—'}
        note={winner?.wape != null && percent(winner.wape) + ' pooled daily WAPE'}
        description="Selected model for the run based on its pooled backtest score." />
      <MetricCard label="Products evaluated" value={products == null ? '—' : count.format(products)}
        note={run.details.revenue_coverage != null && percent(run.details.revenue_coverage) + ' training revenue coverage'}
        description="Coverage is the selected products’ share of gross revenue through the first training cutoff." />
      <MetricCard label="Evaluation windows" value={windowCount || '—'}
        note={windows.length > 0 && dateLabel(windows[0].start) + ' – ' + dateLabel(windows.at(-1)?.end)}
        description="Forecasts were evaluated against later sales in each held-out period." />
    </dl>
    {Object.entries(data.failures ?? {}).map(([model, failure]) =>
      <div className="planning-callout" key={model}><strong>{model} training failed</strong><p>{failure}</p></div>)}
    <Comparison title="Model comparison" rows={data.overall} winner={run.model}
      subtitle="Daily errors pooled across held-out windows. Lower absolute and scaled errors are better. Bias is best near zero." />
    <Panel className="planning-definitions">
      <details>
        <summary>Metric definitions</summary>
        <dl>{scoreColumns.map(column => <div key={column.key}><dt>{column.label}</dt><dd>{column.detail}</dd></div>)}</dl>
      </details>
    </Panel>
    <Comparison title="Evaluation windows" rows={data.windows} windows
      subtitle={run.details.horizon + ' days of later observations evaluated after each training cutoff.'} />
  </>
}

export function EvaluationPanel() {
  const [refresh, setRefresh] = useState(0)
  const [policyRefresh, setPolicyRefresh] = useState(0)
  const [starting, setStarting] = useState(false)
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [product, setProduct] = useState('')
  const [cohort, setCohort] = useState(100)
  const [selectedRun, setSelectedRun] = useState('')
  const runs = useApi<Run[]>(base + '/models?limit=20', refresh)
  const metrics = useApi<Metrics>(base + '/metrics?include_products=false' + (selectedRun ? '&run_id=' + selectedRun : ''), refresh)
  const completed = runs.status === 'ready' ? runs.data.filter(run => run.status === 'completed') : []
  const capabilities = useApi<Capabilities>('/api/capabilities', policyRefresh)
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
  const data = metrics.status === 'ready' ? metrics.data : undefined
  const run = data?.run
  const productIds = data?.product_ids ?? [...new Set(data?.products.flatMap(row => row.unique_id ? [row.unique_id] : []))]

  return <>
    <Panel title="Evaluation run" className="planning-controls" subtitle={run && 'Run ' + run.id +
      (run.finished_at ? ' · Completed ' + dateLabel(run.finished_at) : '')}
      action={access?.mode === 'demo' && <StatusBadge tone="info">Read-only demo</StatusBadge>}>
      {completed.length > 1 && <div className="planning-selectors"><label>Saved run <select value={selectedRun}
        onChange={event => { setSelectedRun(event.target.value); setProduct('') }}>
        <option value="">Latest completed run</option>
        {completed.map(item => <option key={item.id} value={item.id}>Run {item.id} · {item.model}</option>)}
      </select></label></div>}
      {access?.mode === 'demo' ? <p className="planning-muted">You can browse prepared results. Training and regenerating forecasts are disabled in demo mode.</p>
        : access && !access.administrative_actions && <p className="planning-muted">Administrative training is disabled in this environment.</p>}
      {capabilities.status === 'loading' && <LoadingState label="Checking training permissions" />}
      {capabilities.status === 'error' && <ErrorState service="Training permissions" message={capabilities.message}
        retry={() => setPolicyRefresh(value => value + 1)} />}
      {access?.administrative_actions && access.mode !== 'demo' && <div className="planning-selectors">
        <label>Training product limit <select value={cohort} onChange={event => setCohort(Number(event.target.value))}>
          <option value={100}>100 products</option><option value={500}>500 products</option>
        </select></label>
        {access.admin_token_required && <label>Admin token <input type="password" value={token}
          autoComplete="off" onChange={event => setToken(event.target.value)} /></label>}
        <button type="button" onClick={train} disabled={starting || running || runs.status !== 'ready' ||
          (access.admin_token_required && !token.trim())}>Train model</button>
      </div>}
      {(starting || running) && <p role="status">Training forecasting models…</p>}
      {access?.administrative_actions && (error || latest?.error) &&
        <ErrorState service="Model training" message={error || latest?.error || 'Training failed.'} />}
      {runs.status === 'error' && metrics.status === 'ready' && <ErrorState service="Saved evaluation runs" message={runs.message}
        retry={() => setRefresh(value => value + 1)} />}
    </Panel>
    {metrics.status === 'loading' && <LoadingState label="Loading evaluation results" />}
    {metrics.status === 'error' && <ErrorState service="Model evaluation" message={metrics.message} retry={() => setRefresh(value => value + 1)} />}
    {data && (run ? <>
      <EvaluationSummary data={data} run={run} />
      <EvaluationDiagnostics key={run.id} run={run} />
      {productIds.length > 0 && <Panel title="Product evaluation" subtitle="Review model errors and the demand profile for an individual product.">
        <div className="planning-selectors"><label>Product <select value={product} onChange={event => setProduct(event.target.value)}>
          <option value="">Select a product</option>
          {productIds.map(code => <option key={code} value={code}>{code}</option>)}
        </select></label></div>
      </Panel>}
      {product && <ProductDiagnostics key={run.id + '/' + product} run={run} product={product} />}
    </> : <EmptyState title="No evaluation runs yet." description="Model comparisons and backtest scores appear after a completed evaluation run." />)}
  </>
}
