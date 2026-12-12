import { useEffect, useState } from 'react'
import { compareSavedForecasts, summarizeForecast, weeklyForecastPeriods, type ForecastPeriod, type ForecastPoint as Point } from './forecast-analysis'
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

function DemandChart({ label, points, boundary, predictedLabel = 'Predicted demand', weekly = false, peakDate }: {
  label: string; points: ForecastPeriod[]; boundary?: number; predictedLabel?: string; weekly?: boolean; peakDate?: string
}) {
  const [hover, setHover] = useState<number>()
  const hasActual = points.some(point => point.y != null)
  const hasPrediction = points.some(point => point.predicted != null)
  const bounded = points.some(point => point.lower != null && point.upper != null)
  if (!hasActual && !hasPrediction) return <EmptyState title="No demand values available"
    description="The saved run has no observations or predictions for this product and period." />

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
  const peakIndex = peakDate ? points.findIndex(point => point.date === peakDate && point.y != null) : -1
  const peak = peakIndex < 0 ? undefined : points[peakIndex]

  return <div className="demand-chart">
    <div className="planning-chart-header">
      <span>{weekly ? 'Units per week' : 'Units per day'}</span>
      <ul className="planning-legend" aria-label="Chart legend">
        {hasActual && <li><span className="planning-key actual" />Observed sales</li>}
        {hasPrediction && <li><span className="planning-key predicted" />{predictedLabel}</li>}
        {bounded && <li><span className="planning-key interval" />Daily prediction interval</li>}
        {peak && <li><span className="forecast-peak-key" />Peak observed day</li>}
      </ul>
    </div>
    <div className="planning-plot-layout">
      <div className="planning-y-axis" aria-hidden="true">
        {ticks.map(tick => <span key={tick}>{count.format(tick)}</span>)}
      </div>
      <div className="planning-plot-body">
        <div className="planning-plot" tabIndex={0} role="group"
          aria-label={label + '. Use the arrow keys to inspect dates.'}
          onFocus={() => setHover(0)} onBlur={() => setHover(undefined)}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            if (event.key === 'Home') setHover(0)
            else if (event.key === 'End') setHover(last)
            else setHover(index => Math.max(0, Math.min(last, (index ?? 0) + (event.key === 'ArrowLeft' ? -1 : 1))))
          }} onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect()
          if (bounds.width > 0) {
            const index = Math.round((event.clientX - bounds.left) / bounds.width * last)
            setHover(Math.max(0, Math.min(last, index)))
          }
        }} onPointerLeave={event => {
          if (event.currentTarget !== document.activeElement) setHover(undefined)
        }}>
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
            {(['y', 'predicted'] as const).flatMap(key => points.map((point, index) => {
              const value = point[key]
              if (value == null || points[index - 1]?.[key] != null || points[index + 1]?.[key] != null) return null
              return <line key={key + index} x1={x(index) - 6} x2={x(index) + 6} y1={y(value)} y2={y(value)}
                className={'planning-series ' + (key === 'y' ? 'actual' : 'predicted')} />
            }))}
            {hover != null && active && <line x1={x(hover)} x2={x(hover)} y1="0" y2="100" className="forecast-guide" />}
          </svg>
          {peak?.y != null && <span aria-hidden="true" className="forecast-peak-marker"
            style={{ left: x(peakIndex) / 10 + '%', top: y(peak.y) + '%' }} />}
          {hover != null && active && <div className="planning-chart-tip" aria-live="polite" data-side={hover < last / 2 ? 'left' : 'right'}>
            <strong>{active.endDate && active.endDate !== active.date ? dateLabel(active.date) + ' – ' + dateLabel(active.endDate) : dateLabel(active.date)}</strong>
            {active.dayCount != null && active.dayCount < 7 && <span>Partial week · {active.dayCount} recorded {active.dayCount === 1 ? 'day' : 'days'}</span>}
            {active.y != null && <span>Observed · {count.format(active.y)} units</span>}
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

function ForecastValues({ label, points, actual, predicted, weekly = false }: {
  label: string; points: ForecastPeriod[]; actual?: boolean; predicted?: boolean; weekly?: boolean
}) {
  if (!points.length) return null
  const bounded = predicted && points.some(point => point.lower != null && point.upper != null)
  return <details className="planning-details">
    <summary>{label}</summary>
    <div className="table-wrap" tabIndex={0} role="region" aria-label={label + ' table'}><table aria-label={label}>
      <thead><tr><th scope="col">{weekly ? 'Week' : 'Date'}</th>
        {weekly && <th scope="col">Days represented</th>}
        {actual && <th scope="col">Actual units</th>}{predicted && <th scope="col">Predicted units</th>}
        {bounded && <><th scope="col">Lower bound</th><th scope="col">Upper bound</th></>}</tr></thead>
      <tbody>{points.map((point, index) => <tr key={point.date + index}>
        <th scope="row">{point.date}{point.endDate && point.endDate !== point.date && ' – ' + point.endDate}</th>
        {weekly && <td>{point.dayCount}</td>}
        {actual && <td>{point.y == null ? '—' : count.format(point.y)}</td>}{predicted && <td>{point.predicted == null ? '—' : count.format(point.predicted)}</td>}
        {bounded && <><td>{number(point.lower)}</td><td>{number(point.upper)}</td></>}
      </tr>)}</tbody>
    </table></div>
  </details>
}

function ForecastComparison({ primary, url }: { primary: Series; url: string }) {
  const [refresh, setRefresh] = useState(0)
  const comparison = useApi<Series>(url, refresh)
  if (comparison.status === 'loading') return <LoadingState label="Loading comparison forecast" />
  if (comparison.status === 'error') return <ErrorState service="Forecast comparison" message={comparison.message} retry={() => setRefresh(value => value + 1)} />
  const other = comparison.data
  const scores = compareSavedForecasts(primary, other)

  return <Panel title="Model comparison" subtitle="Saved forecasts for this product, matched on dates covered by both models.">
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Forecast model comparison table">
      <table aria-label="Forecast model comparison" className="forecast-comparison-table">
        <thead><tr><th scope="col">Model</th><th scope="col">Projected units</th><th scope="col">Daily backtest WAPE</th></tr></thead>
        <tbody>
          <tr><th scope="row">{primary.model ?? primary.run.model ?? '—'} <small>Primary</small></th>
            <td>{scores.forecastDays > 0 ? count.format(scores.primaryUnits) : '—'}</td><td>{percent(scores.primaryWape)}</td></tr>
          <tr><th scope="row">{other.model ?? other.run.model ?? '—'} <small>Comparison</small></th>
            <td>{scores.forecastDays > 0 ? count.format(scores.comparisonUnits) : '—'}</td><td>{percent(scores.comparisonWape)}</td></tr>
        </tbody>
      </table>
    </div>
    <p className="planning-caption">
      {scores.forecastDays ? `Projected units cover ${scores.forecastDays} shared forecast days. ` : 'There are no shared forecast days. '}
      {scores.scoredDays ? `Daily WAPE uses ${scores.scoredDays} matched backtest days and divides total absolute error by observed units.` :
        'There are no backtest days with matched observations and predictions.'}
      {scores.scoredDays > 0 && scores.primaryWape == null && ' WAPE is unavailable because no units were sold on those days.'}
    </p>
  </Panel>
}

function ProductForecast({ run, product, products, selectProduct }: {
  run: Run; product: string; products: Results['products']; selectProduct: (product: string) => void;
}) {
  const [model, setModel] = useState('')
  const [comparison, setComparison] = useState('')
  const [options, setOptions] = useState<string[]>([])
  const [weekly, setWeekly] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const url = base + '/products/' + encodeURIComponent(product) + '?run_id=' + run.id
  const series = useApi<Series>(url + (model ? '&model=' + encodeURIComponent(model) : ''), refresh)
  useEffect(() => {
    if (series.status === 'ready' && series.data.available_models) setOptions(series.data.available_models)
  }, [series])
  const data = series.status === 'ready' ? series.data : undefined
  const activeModel = model || options[0]
  const comparisonOptions = options.filter(name => name !== activeModel)
  const level = run.details.interval_level
  const availableBounds = data?.future.some(point => point.lower != null && point.upper != null)
  const summary = data && summarizeForecast(data.history, data.future)
  const history = data && (weekly ? weeklyForecastPeriods(data.history, data.future[0]?.date) : data.history)
  const future = data && (weekly ? weeklyForecastPeriods(data.future) : data.future)
  const validation = data && (weekly ? weeklyForecastPeriods(data.validation) : data.validation)

  return <div className="forecast-workspace">
    <Panel title="Forecast settings" className="planning-controls">
      <div className="planning-selectors">
        <label>Product <select value={product} onChange={event => {
          setModel('')
          setComparison('')
          setOptions([])
          selectProduct(event.target.value)
        }}>
          {products.map(item => <option key={item.product_id} value={item.product_id}>
            {item.product_id}{item.description && ' · ' + item.description}
          </option>)}
        </select></label>
        {options.length > 0 && <label>Forecast model <select value={model} onChange={event => {
          const next = event.target.value
          if ((next || options[0]) === comparison) setComparison('')
          setModel(next)
        }}>
          <option value="">Selected model</option>
          {options.map(name => <option key={name} value={name}>{name}</option>)}
        </select></label>}
        {comparisonOptions.length > 0 && <label>Compare with <select value={comparison}
          onChange={event => setComparison(event.target.value)}>
          <option value="">Choose a model</option>
          {comparisonOptions.map(name => <option key={name} value={name}>{name}</option>)}
        </select></label>}
      </div>
    </Panel>
    {series.status === 'loading' && <LoadingState label="Loading product forecast" />}
    {series.status === 'error' && <ErrorState service="Product forecast" message={series.message} retry={() => setRefresh(value => value + 1)} />}
    {data && history && future && validation && summary && <>
      <dl className="metrics planning-metrics">
        <MetricCard label={model ? 'Viewing model' : 'Selected model'} value={data.model ?? run.model ?? '—'}
          note={data.segment ? data.segment + ' demand' : undefined}
          description="The model displayed for this product. The saved run may use a different model for each demand segment." />
        <MetricCard label="Forecast horizon" value={run.details.horizon + ' days'}
          note={spanDates(data.future)} description="The number of days predicted after the final day in the historical dataset." />
        <MetricCard label="Last trained" value={dateLabel(run.finished_at)} note={run.details.training_end && 'Sales through ' + dateLabel(run.details.training_end)}
          description="When the model was fit. Predictions start after the last sales date, independent of the training date." />
      </dl>
      <Panel title={run.details.horizon + '-day forecast'} className="forecast-outlook"
        subtitle={'Observed sales · ' + spanDates(data.history)}
        action={<label className="forecast-view-control">Forecast view <select value={weekly ? 'weekly' : 'daily'}
          onChange={event => setWeekly(event.target.value === 'weekly')}>
          <option value="daily">Daily</option><option value="weekly">Weekly</option>
        </select></label>}>
        {(summary.forecastDays > 0 || summary.peak?.y != null) && <dl className="forecast-summary">
          {summary.forecastDays > 0 && <div>
            <dt>Projected units</dt>
            <dd><strong>{count.format(summary.units)} units</strong> over {summary.forecastDays} saved forecast {summary.forecastDays === 1 ? 'day' : 'days'}</dd>
          </div>}
          {summary.peak?.y != null && <div>
            <dt>Peak observed day</dt>
            <dd><strong>{count.format(summary.peak.y)} units</strong> on {dateLabel(summary.peak.date)}</dd>
          </div>}
        </dl>}
        <DemandChart label={`Historical and future ${weekly ? 'weekly' : 'daily'} demand`} points={[...history, ...future]}
          boundary={history.length} weekly={weekly} peakDate={weekly ? undefined : summary.peak?.date} predictedLabel="Forecast units" />
        <div className="planning-callout">
          {weekly ? <p>Weekly values sum recorded days in seven-day periods. The history and forecast are grouped on either side of the forecast start. Prediction intervals describe individual days and appear in Daily view.</p> :
            <p>{availableBounds ? (level == null ? 'The shaded band shows saved daily prediction intervals. ' :
              'The shaded band shows saved daily prediction intervals with a ' + percent(level <= 1 ? level : level / 100).replace('.00', '') + ' coverage target. ')
              + 'Observed sales can fall outside the band.' : 'The saved forecast has no daily prediction interval for this model and product.'}</p>}
          <p>{data.segment === 'Lumpy' ?
            'Lumpy demand combines irregular sales with variable order sizes. Use forecast totals to assess volume and allow for large misses on individual days.' :
            'Recorded sales are used as a proxy for demand. Stock availability and promotions are unknown.'}
            {summary.zeroDays > 0 && ` No sales were recorded on ${summary.zeroDays} of the ${summary.observedDays} displayed days.`}</p>
        </div>
        <ForecastValues label="View forecast values" points={future} weekly={weekly} predicted />
        <ForecastValues label="View historical observations" points={history} weekly={weekly} actual />
      </Panel>
      {comparison && comparison !== data.model &&
        <ForecastComparison primary={data} url={url + '&model=' + encodeURIComponent(comparison)} />}
      <Panel title="Backtest actual versus predicted demand" className="forecast-backtest" subtitle={spanDates(data.validation)}>
        <DemandChart label="Backtest actual versus predicted demand" points={validation} weekly={weekly} predictedLabel="Backtest prediction" />
        <ForecastValues label="View backtest values" points={validation} weekly={weekly} actual predicted />
      </Panel>
    </>}
  </div>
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
  { key: 'mae', label: 'MAE', detail: 'How many units the forecast missed by on average. An MAE of 10 means a typical absolute miss of 10 units per prediction.' },
  { key: 'rmse', label: 'RMSE', detail: 'Error in units that gives more weight to large misses. Use it to see how strongly large misses affect the score.' },
  { key: 'wape', label: 'WAPE', detail: 'Total absolute error divided by total observed demand. A WAPE of 100% means the absolute misses add up to the observed volume.' },
  { key: 'mase', label: 'MASE', detail: 'Absolute error scaled to the naïve benchmark’s error in training. Below 1 indicates smaller errors on that scale.' },
  { key: 'bias', label: 'Bias', detail: 'Average forecast minus actual demand in units. Positive means overforecasting, negative means underforecasting, and opposite errors can cancel.' },
] as const
type Group = 'segment' | 'horizon' | 'frequency' | 'volume' | 'lead_week'
type Score = (typeof scoreColumns)[number]['key']
const groupLabels: Record<Group, string> = {
  segment: 'Segment', horizon: 'Lead day', frequency: 'Demand frequency', volume: 'Sales volume', lead_week: 'Lead week',
}

function byWape(a: Metric, b: Metric) {
  return (a.wape ?? Infinity) - (b.wape ?? Infinity) || a.mae - b.mae || a.model.localeCompare(b.model)
}

function bestScores(rows: Metric[]) {
  return new Map<Score, number>(scoreColumns.flatMap(({ key }) => {
    const values = rows.flatMap(row => {
      const value = row[key]
      return value == null ? [] : [key === 'bias' ? Math.abs(value) : value]
    })
    return values.length > 1 ? [[key, Math.min(...values)]] : []
  }))
}

function Comparison({ title, rows, windows, group, winner, subtitle, ranked, action, definitions }: {
  title: string; rows: Metric[]; windows?: boolean; group?: Group; winner?: string | null;
  subtitle?: React.ReactNode; ranked?: boolean; action?: React.ReactNode; definitions?: boolean;
}) {
  const displayRows = ranked ? [...rows].sort(byWape)
    : windows ? [...rows].sort((a, b) => (a.cutoff ?? '').localeCompare(b.cutoff ?? '') || byWape(a, b))
      : rows
  const best = ranked ? bestScores(rows) : undefined
  return <Panel title={title} subtitle={subtitle} action={action} className="evaluation-comparison">
    {rows.length === 0 ? <EmptyState title="No scores recorded" description="The completed run has no metrics for this breakdown." /> :
      <div className="table-wrap planning-score-scroll" tabIndex={0} role="region" aria-label={title + ' results'}>
        <table aria-label={title} className="planning-score-table">
        <thead><tr>{ranked && <th scope="col" className="score-rank">WAPE rank</th>}
          {windows && <th scope="col">Training cutoff</th>}
          <th scope="col">Model</th>{group && <th scope="col">{groupLabels[group]}</th>}
          {scoreColumns.map(column => <th scope="col" className="score-numeric" key={column.key}
            aria-sort={ranked && column.key === 'wape' ? 'ascending' : undefined}>{column.label}</th>)}
          <th scope="col" className="score-numeric">Products</th><th scope="col" className="score-numeric">Predictions</th>
          <th scope="col" className="score-numeric">Fit time (s)</th>
        </tr></thead>
        <tbody>{displayRows.map((row, index) => <tr key={row.model + (row.cutoff ?? '') + (group ? row[group] : '')} data-winner={winner === row.model}>
          {ranked && <td className="score-rank">{row.wape == null ? '—' : index + 1}</td>}
          {windows && <td>{row.cutoff ? <time dateTime={row.cutoff}>{row.cutoff}</time> : '—'}</td>}
          <th scope="row">{row.model}{winner === row.model && <StatusBadge>Selected</StatusBadge>}</th>
          {group && <td>{row[group] ?? '—'}</td>}
          {scoreColumns.map(({ key }) => {
            const value = row[key]
            const text = key === 'wape' ? percent(value) : number(value)
            const bestValue = best?.get(key)
            const isBest = value != null && bestValue != null &&
              (key === 'bias' ? Math.abs(value) : value) === bestValue
            return <td key={key} className="score-numeric">{isBest
              ? <strong className="score-best"><span className="score-description">Best {key === 'bias' ? 'bias' : key.toUpperCase()} </span>{text}</strong>
              : text}</td>
          })}
          <td className="score-numeric">{count.format(row.products)}</td><td className="score-numeric">{count.format(row.predictions)}</td>
          <td className="score-numeric">{number(row.training_seconds)}</td>
        </tr>)}</tbody>
      </table></div>}
    {ranked && rows.length > 1 && <p className="evaluation-table-note">Highlighted values show the best score in each error column. Bias is best closest to zero.</p>}
    {definitions && <details className="planning-definitions">
      <summary>Metric definitions</summary>
      <dl>{scoreColumns.map(column => <div key={column.key}><dt>{column.label}</dt><dd>{column.detail}</dd></div>)}</dl>
    </details>}
  </Panel>
}

function EvaluationWindows({ rows, run }: { rows: Metric[]; run: Run }) {
  const models = [...new Set(rows.map(row => row.model))].sort()
  const [selected, setSelected] = useState(() => run.model && models.includes(run.model) ? run.model : '')
  const displayed = selected ? rows.filter(row => row.model === selected) : rows
  return <Comparison title="Evaluation windows" rows={displayed} windows
    subtitle={run.details.horizon + ' days of later observations evaluated after each training cutoff.'}
    action={models.length > 1 && <label className="evaluation-model-filter">Window model
      <select value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">All models</option>
        {models.map(model => <option key={model}>{model}</option>)}
      </select>
    </label>} />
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
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Demand segment summary results"><table aria-label="Demand segment summary">
      <thead><tr><th scope="col">Segment</th><th scope="col">Products</th><th scope="col">Zero-demand days</th><th scope="col">Training units</th></tr></thead>
      <tbody>{summary.data.segments.map(row => <tr key={row.segment}><th scope="row">{row.segment}</th><td>{count.format(row.products)}</td>
        <td>{percent(row.zero_frequency)}</td><td>{row.training_units == null ? '—' : count.format(row.training_units)}</td>
      </tr>)}</tbody>
    </table></div>
  </Panel>
}

function EvaluationDiagnostics({ run, dailyScores }: { run: Run; dailyScores: Metric[] }) {
  const [refresh, setRefresh] = useState(0)
  const report = useApi<ComparisonData>(base + '/comparison?run_id=' + run.id, refresh)
  if (report.status === 'loading') return <LoadingState label="Loading forecast diagnostics" />
  if (report.status === 'error') return <ErrorState service="Forecast diagnostics" message={report.message}
    retry={() => setRefresh(value => value + 1)} />
  const data = report.data
  const weekly = data.weekly ?? []
  const pooledWeekly = weekly.filter(row => row.lead_week == null)
  const leadWeeks = weekly.filter(row => row.lead_week != null)
  const weeklyLeader = pooledWeekly.filter(row => row.wape != null).sort(byWape)[0]
  const selectedDaily = dailyScores.find(row => row.model === run.model)?.wape
  const selectedWeekly = pooledWeekly.find(row => row.model === run.model)?.wape
  return <>
    {pooledWeekly.length > 0 && <Comparison title="Weekly demand evaluation" rows={pooledWeekly} ranked
      subtitle={<>
        {selectedDaily != null && selectedWeekly != null &&
          <span className="evaluation-weekly-line"><strong>{run.model}</strong> had {percent(selectedDaily)} daily WAPE and {percent(selectedWeekly)} weekly WAPE.</span>}
        {weeklyLeader && <span className="evaluation-weekly-line"><strong>{weeklyLeader.model}</strong> had the lowest weekly WAPE at {percent(weeklyLeader.wape)}.</span>}
        Weekly scores compare seven-day totals. Daily over- and underforecasts can offset within a week, so the scores answer different planning questions.
      </>} />}
    {leadWeeks.length > 0 && <details className="planning-diagnostics">
      <summary>Performance by forecast lead week</summary>
      <Comparison title={pooledWeekly.length ? 'Weekly performance by lead week' : 'Weekly demand evaluation'} rows={leadWeeks} group="lead_week" />
    </details>}
    {!!data.segments?.length && <Comparison title="Daily performance by demand segment" rows={data.segments} group="segment"
      subtitle="Compare model errors for products with similar demand patterns." />}
    <SegmentSummary run={run} />
    <Panel title="Additional model diagnostics" subtitle="Inspect alternative aggregations, model policy, and prediction intervals.">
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
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Prediction interval evaluation results"><table aria-label="Prediction interval evaluation"><thead><tr><th scope="col">Model</th>
          <th scope="col">Target coverage</th><th scope="col">Held-out coverage</th>
          <th scope="col">Mean width (units)</th><th scope="col">Predictions</th></tr></thead>
          <tbody>{data.intervals.map(row => <tr key={row.model}><th scope="row">{row.model}</th>
            <td>{percent(row.level == null || row.level <= 1 ? row.level : row.level / 100)}</td>
            <td>{percent(row.coverage)}</td><td>{number(row.mean_width)}</td><td>{count.format(row.predictions)}</td></tr>)}
          </tbody>
        </table></div>
      </details>}
      {!data.policy_backtest && !data.horizons?.length && !data.frequency?.length &&
        !data.volume?.length && !data.intervals?.length && !Object.keys(data.policy ?? {}).length &&
        <EmptyState title="No additional diagnostics" description="This run has no further breakdowns or interval scores." />}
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
    {winner?.wape != null && <aside className="evaluation-explanation" aria-label="How to read model error">
      <h2>How to read model error</h2>
      <p><strong>{percent(winner.wape)} daily WAPE</strong> means the absolute misses added up to about {count.format(winner.wape * 100)} units for every 100 units observed.
        {winner.wape >= 0.9 ? ' That is substantial error relative to demand.' : ''} The benchmark selected the lowest pooled daily WAPE among the candidates. Accuracy on other products and dates remains unknown.</p>
    </aside>}
    <Comparison title="Model comparison" rows={data.overall} winner={run.model} ranked definitions
      subtitle="Pooled daily scores across held-out windows, ordered by WAPE. Ties use MAE, then model name." />
    <EvaluationWindows key={run.id} rows={data.windows} run={run} />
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

  return <div className="evaluation-workspace">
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
      <EvaluationDiagnostics key={run.id} run={run} dailyScores={data.overall} />
      {productIds.length > 0 && <Panel title="Product evaluation" subtitle="Review model errors and the demand profile for an individual product.">
        <div className="planning-selectors"><label>Product <select value={product} onChange={event => setProduct(event.target.value)}>
          <option value="">Select a product</option>
          {productIds.map(code => <option key={code} value={code}>{code}</option>)}
        </select></label></div>
      </Panel>}
      {product && <ProductDiagnostics key={run.id + '/' + product} run={run} product={product} />}
    </> : <EmptyState title="No evaluation runs yet." description="Model comparisons and backtest scores appear after a completed evaluation run." />)}
  </div>
}
