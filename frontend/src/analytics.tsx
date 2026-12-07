import { useState, type PointerEvent, type ReactNode } from 'react'
import {
  analyticsUrl, type DateRange, type Granularity, type Overview, type ProductPage,
  type ReturnAnalysis, type SalesCoverage, type SalesSeries,
} from './api'
import { EmptyState, ErrorState, InfoTip, LoadingState, MetricCard, Panel, StatusBadge } from './ui'
import { useApi, type ApiState } from './useApi'
import './analytics.css'

const units = new Intl.NumberFormat('en-GB')
const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })
const velocity = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 })
const shortUnits = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 })
const shortMoney = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', notation: 'compact', maximumFractionDigits: 1 })
const dateLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const dayTick = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthTick = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const emptyRange = { start_date: '', end_date: '' }
const dayMilliseconds = 86_400_000
type SalesMetric = 'net_revenue' | 'gross_units'
type ProductSort = 'units' | 'revenue'

const chartMetrics = {
  net_revenue: { label: 'Net revenue', format: money, axis: shortMoney },
  gross_units: { label: 'Gross units sold', format: units, axis: shortUnits },
  returned_value: { label: 'Returned value', format: money, axis: shortMoney },
}

export function DateFilter({ range, change }: { range: DateRange; change: (range: DateRange) => void }) {
  const [draft, setDraft] = useState(range)
  return (
    <form className="filters date-filter" aria-label="Sales date range" onSubmit={event => {
      event.preventDefault()
      change(draft)
    }}>
      <label>Start date<input type="date" value={draft.start_date} max={draft.end_date || undefined}
        onChange={event => setDraft({ ...draft, start_date: event.target.value })} /></label>
      <label>End date<input type="date" value={draft.end_date} min={draft.start_date || undefined}
        onChange={event => setDraft({ ...draft, end_date: event.target.value })} /></label>
      <button type="submit">Apply dates</button>
      <button type="button" disabled={!draft.start_date && !draft.end_date && !range.start_date && !range.end_date}
        onClick={() => { setDraft(emptyRange); change(emptyRange) }}>Clear dates</button>
    </form>
  )
}

function RequestState({ request, service, retry, label = 'Loading sales data' }: {
  request: ApiState<unknown>; service: string; retry: () => void; label?: string
}) {
  if (request.status === 'error') return <ErrorState service={service} message={request.message} retry={retry} />
  return <LoadingState label={label} />
}

function NoSales() {
  return <Panel><EmptyState title="No sales activity is available for this date range."
    description="Choose dates within the imported history or clear the dates to see all available activity." /></Panel>
}

function periodIndex(period: string, granularity: Granularity) {
  if (granularity === 'daily') return Date.parse(period) / dayMilliseconds
  const [year, month] = period.split('-').map(Number)
  return year * 12 + month - 1
}

function periodDate(index: number, granularity: Granularity) {
  if (granularity === 'daily') return new Date(index * dayMilliseconds)
  return new Date(Date.UTC(Math.floor(index / 12), index % 12, 1))
}

function dateRangeLabel(start: string, end: string) {
  return dateLabel.formatRange(new Date(start), new Date(end))
}

function axisBounds(values: number[]) {
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const spacing = (high - low) / 4 || 1
  const scale = 10 ** Math.floor(Math.log10(spacing))
  const step = ([1, 2, 2.5, 5, 10].find(size => size >= spacing / scale) ?? 10) * scale
  const min = Math.floor(low / step) * step
  const max = Math.ceil((high || (low ? 0 : step)) / step) * step
  return { min, max, ticks: Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => max - i * step) }
}

function PeriodChart({ title, granularity, points, metric, area = false }: {
  title: string
  granularity: Granularity
  points: { period: string; value: number }[]
  metric: keyof typeof chartMetrics
  area?: boolean
}) {
  const [hover, setHover] = useState<number>()
  const { axis, format, label } = chartMetrics[metric]
  if (!points.length) return <EmptyState title="No activity in this period." description={'There are no ' + label.toLowerCase() + ' records for these dates.'} />

  const first = periodIndex(points[0].period, granularity)
  const last = periodIndex(points[points.length - 1].period, granularity)
  const slots = last - first + 1
  const { min, max, ticks } = axisBounds(points.map(point => point.value))
  const x = (index: number) => (index - first + .5) / slots * 1000
  const y = (value: number) => (max - value) / (max - min) * 240
  const baseline = y(0)
  const positions = points.map(point => ({ ...point, index: periodIndex(point.period, granularity) }))
  const selected = positions.find(point => point.index === hover)
  const thisPeriod = granularity === 'daily' ? dayTick : monthTick
  const tickCount = Math.min(slots, 6)
  const tickIndices = Array.from({ length: tickCount }, (_, i) => first + Math.round(i * (slots - 1) / Math.max(1, tickCount - 1)))
  const barWidth = Math.min(76, 700 / slots)
  const segments: (typeof positions)[] = []
  if (area) positions.forEach((point, index) => {
    if (index === 0 || point.index > positions[index - 1].index + 1) segments.push([])
    segments[segments.length - 1].push(point)
  })

  function pointAtPointer(event: PointerEvent<SVGSVGElement>) {
    const plot = event.currentTarget.getBoundingClientRect()
    if (plot.width > 0) {
      const offset = Math.floor((event.clientX - plot.left) / plot.width * slots)
      setHover(first + Math.max(0, Math.min(slots - 1, offset)))
    }
  }

  return <>
    <div className="sales-chart" data-metric={metric}>
      <div className="sales-chart-legend"><i aria-hidden="true" />{label}</div>
      <div className="sales-chart-axis" aria-hidden="true">
        {ticks.map(tick => <span key={tick} style={{ top: y(tick) / 2.4 + '%' }}>{axis.format(tick)}</span>)}
      </div>
      <div className="sales-chart-plot">
        <svg viewBox="0 0 1000 240" preserveAspectRatio="none" aria-hidden="true"
          onPointerMove={pointAtPointer} onPointerDown={pointAtPointer} onPointerLeave={() => setHover(undefined)}>
          {ticks.map(tick => <line key={tick} className="plot-gridline" data-baseline={tick === 0}
            x1="0" x2="1000" y1={y(tick)} y2={y(tick)} />)}
          {segments.filter(segment => segment.length > 1).map(segment => {
            const startX = x(segment[0].index)
            const endX = x(segment[segment.length - 1].index)
            const line = segment.map(point => x(point.index) + ' ' + y(point.value)).join(' L')
            return <g key={segment[0].period}>
              <path className="plot-area" d={`M${startX} ${baseline} L${line} L${endX} ${baseline} Z`} />
              <path className="plot-line" d={'M' + line} />
            </g>
          })}
          {(area ? segments.filter(segment => segment.length === 1).flat() : positions).map(point => <rect key={point.period} className="plot-bar" data-negative={point.value < 0}
            x={x(point.index) - barWidth / 2} y={Math.min(baseline, y(point.value))}
            width={barWidth} height={Math.abs(baseline - y(point.value))} />)}
          {selected && <line className="plot-cursor" x1={x(selected.index)} x2={x(selected.index)} y1="0" y2="240" />}
        </svg>
        {selected && <div className="sales-chart-tooltip" aria-hidden="true"
          style={{ left: Math.min(76, Math.max(22, x(selected.index) / 10)) + '%' }}>
          <span>{granularity === 'daily' ? dateLabel.format(new Date(selected.period)) : monthTick.format(new Date(selected.period))}</span>
          <strong>{format.format(selected.value)}</strong>
        </div>}
      </div>
      <div className="sales-chart-dates" aria-hidden="true">
        {tickIndices.map(index => <span key={index} style={{ left: 'clamp(20px, ' + x(index) / 10 + '%, calc(100% - 20px))' }}>
          {thisPeriod.format(periodDate(index, granularity))}
        </span>)}
      </div>
    </div>
    <details className="sales-chart-data">
      <summary>View chart data</summary>
      <div className="table-wrap"><table aria-label={title}>
        <thead><tr><th scope="col">Period starting</th><th scope="col">{label}</th></tr></thead>
        <tbody>{points.map(point => <tr key={point.period}><th scope="row">{point.period}</th><td>{format.format(point.value)}</td></tr>)}</tbody>
      </table></div>
    </details>
  </>
}

function Trend({ title, subtitle, series, metric, area, action }: {
  title: string; subtitle?: string; series: SalesSeries; metric: SalesMetric; area?: boolean; action?: ReactNode
}) {
  return <Panel title={title} subtitle={subtitle} action={action} className="sales-trend-panel">
    <PeriodChart title={title} granularity={series.granularity} metric={metric} area={area}
      points={series.points.map(point => ({ period: point.period, value: Number(point[metric]) }))} />
  </Panel>
}

function ProductTable({ title, products, showVelocity, pick, selected }: {
  title: string; products: ProductPage; showVelocity?: boolean; pick?: (code: string) => void; selected?: string
}) {
  if (!products.items.length) return <EmptyState title="No ranked products"
    description="The selected dates have no qualifying product activity." />

  return <div className="table-wrap">
    <table aria-label={title} className="product-ranking">
      <thead><tr>
        <th scope="col" className="rank-cell">Rank</th><th scope="col">Product</th>
        <th scope="col">Gross units sold</th><th scope="col">Gross revenue</th><th scope="col">Returned units</th>
        {showVelocity && <th scope="col">Units per day</th>}
      </tr></thead>
      <tbody>{products.items.map((product, index) => (
        <tr key={product.stock_code} data-selected={selected === product.stock_code}>
          <td className="rank-cell">{products.offset + index + 1}</td>
          <th scope="row">
            {pick ? <button type="button" className="product-pick" aria-pressed={selected === product.stock_code}
              onClick={() => pick(product.stock_code)}>{product.description || product.stock_code}</button>
              : product.description || product.stock_code}
            {product.description && <small className="product-code">{product.stock_code}</small>}
          </th>
          <td>{units.format(product.gross_units)}</td><td>{money.format(Number(product.gross_revenue))}</td>
          <td>{units.format(product.returned_units)}</td>
          {showVelocity && <td>{velocity.format(Number(product.units_per_day))}</td>}
        </tr>
      ))}</tbody>
    </table>
  </div>
}

function RankedProducts({ range, showVelocity = false }: { range: DateRange; showVelocity?: boolean }) {
  const [sort, setSort] = useState<ProductSort>('units')
  const [refresh, setRefresh] = useState(0)
  const products = useApi<ProductPage>(analyticsUrl('products', { ...range, sort, limit: showVelocity ? 10 : 5 }), refresh)
  const title = showVelocity ? 'Product rankings and sales velocity' : 'Top products'
  return <Panel title={title} subtitle={showVelocity ? 'Units per day averages gross units sold over the covered calendar days.' : 'Leading products for the selected dates.'}
    action={<label className="analytics-select"><span>Rank by</span>
      <select value={sort} onChange={event => setSort(event.target.value === 'revenue' ? 'revenue' : 'units')}>
        <option value="units">Units sold</option><option value="revenue">Gross revenue</option>
      </select>
    </label>}>
    {products.status === 'ready'
      ? <ProductTable title={title} products={products.data} showVelocity={showVelocity} />
      : <RequestState request={products} service="Product rankings" label="Loading product rankings" retry={() => setRefresh(refresh + 1)} />}
  </Panel>
}

const overviewMetrics = [
  { key: 'net_revenue', label: 'Net revenue', format: money, description: 'Gross revenue less the recorded value of returns.' },
  { key: 'gross_revenue', label: 'Gross revenue', format: money, description: 'Revenue from qualifying positive sales before subtracting returns.' },
  { key: 'order_count', label: 'Orders', format: units, description: 'Distinct invoices containing at least one qualifying sale line.' },
  { key: 'gross_units', label: 'Units sold', format: units, description: 'Units recorded on qualifying positive sale lines before returns.' },
  { key: 'returned_units', label: 'Returned units', format: units, description: 'Absolute quantity on qualifying negative lines, including cancellations recorded as negative quantities.' },
] as const

function previousWindow(range: DateRange, coverage: SalesCoverage | null): DateRange | undefined {
  if (!coverage) return undefined
  const start = range.start_date || coverage.start_date
  const end = range.end_date || coverage.end_date
  if (start < coverage.start_date || end > coverage.end_date || start > end) return undefined
  const dayBefore = Date.parse(start) - dayMilliseconds
  const precedingStart = dayBefore - (Date.parse(end) - Date.parse(start))
  if (precedingStart < Date.parse(coverage.start_date)) return undefined
  return {
    start_date: new Date(precedingStart).toISOString().slice(0, 10),
    end_date: new Date(dayBefore).toISOString().slice(0, 10),
  }
}

function OverviewMetrics({ totals, comparison }: { totals: Overview; comparison?: Overview }) {
  return <dl className="metrics overview-metrics">
    {overviewMetrics.map(({ key, label, format, description }) => {
      const value = Number(totals[key])
      const prior = comparison ? Number(comparison[key]) : 0
      const change = prior > 0 ? (value - prior) / prior : undefined
      return <MetricCard key={key} label={label} value={format.format(value)} description={description}
        note={change !== undefined
          ? <span className="metric-comparison">{change > 0 ? '+' : ''}{percent.format(change)} vs prior period</span>
          : key === 'returned_units' ? money.format(Number(totals.returned_value)) + ' returned value' : undefined} />
    })}
  </dl>
}

function ComparedOverview({ totals, comparisonRange }: { totals: Overview; comparisonRange: DateRange }) {
  const previous = useApi<Overview>(analyticsUrl('overview', comparisonRange))
  return <>
    <OverviewMetrics totals={totals} comparison={previous.status === 'ready' ? previous.data : undefined} />
    {previous.status === 'ready'
      ? <p className="comparison-window">Prior period · {dateRangeLabel(comparisonRange.start_date, comparisonRange.end_date)}. Percentage comparisons require a positive prior value.</p>
      : previous.status === 'error' && <p className="comparison-window">The prior period could not be loaded.</p>}
  </>
}

function CoveragePanel({ request, range, sales, retry }: {
  request: ApiState<Overview>; range: DateRange; sales?: SalesSeries; retry: () => void
}) {
  const coverage = request.status === 'ready' ? request.data.coverage : null
  const recent = sales?.points.slice(-3).reverse() ?? []
  const selectedStart = coverage && range.start_date && range.start_date > coverage.start_date ? range.start_date : coverage?.start_date
  const selectedEnd = coverage && range.end_date && range.end_date < coverage.end_date ? range.end_date : coverage?.end_date
  const validSelection = selectedStart && selectedEnd && selectedStart <= selectedEnd

  return <Panel title="Data coverage" className="coverage-panel">
    {request.status !== 'ready'
      ? <RequestState request={request} service="Historical coverage" retry={retry} label="Loading historical coverage" />
      : coverage ? <>
        <div className="coverage-source"><StatusBadge tone="neutral">Historical transactions</StatusBadge></div>
        <dl className="coverage-list">
          <div><dt>Available history</dt><dd>{dateRangeLabel(coverage.start_date, coverage.end_date)}</dd></div>
          <div><dt>Days with recorded activity</dt><dd>{units.format(coverage.active_days)}</dd></div>
          {validSelection && (range.start_date || range.end_date) &&
            <div><dt>Covered selection</dt><dd>{dateRangeLabel(selectedStart, selectedEnd)}</dd></div>}
        </dl>
      </> : <EmptyState title="Sales history is empty" description="The analytics service has no imported transactions." />}
    {recent.length > 0 && <>
      <h3>Recent months</h3>
      <dl className="recent-sales" aria-label="Recent historical net revenue">
        {recent.map(point => <div key={point.period}><dt>{monthTick.format(new Date(point.period))}</dt>
          <dd>{money.format(Number(point.net_revenue))}</dd></div>)}
      </dl>
    </>}
  </Panel>
}

export function OverviewPanel({ range }: { range: DateRange }) {
  const [refresh, setRefresh] = useState(0)
  const retry = () => setRefresh(refresh + 1)
  const overview = useApi<Overview>(analyticsUrl('overview', range), refresh)
  const sales = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'monthly' }), refresh)
  const coverage = overview.status === 'ready' ? overview.data.coverage : null
  const comparisonRange = previousWindow(range, coverage)

  if (overview.status === 'error' && sales.status === 'error') {
    return <RequestState request={overview} service="Sales overview" retry={retry} />
  }
  if (sales.status === 'ready' && !sales.data.points.length) return <>
    <NoSales />
    <CoveragePanel request={overview} range={range} retry={retry} />
  </>

  return <>
    {overview.status === 'ready'
      ? comparisonRange ? <ComparedOverview totals={overview.data} comparisonRange={comparisonRange} /> : <OverviewMetrics totals={overview.data} />
      : <RequestState request={overview} service="Sales overview" retry={retry} />}
    <div className="analytics-grid overview-grid">
      {sales.status === 'ready'
        ? <Trend title="Monthly sales trend" subtitle="Net revenue by invoice month, including returns." series={sales.data} metric="net_revenue" area />
        : <RequestState request={sales} service="Monthly sales trend" retry={retry} label="Loading monthly sales trend" />}
      <CoveragePanel request={overview} range={range} sales={sales.status === 'ready' ? sales.data : undefined} retry={retry} />
    </div>
    <RankedProducts range={range} />
  </>
}

function ReturnsPanel({ range }: { range: DateRange }) {
  const [refresh, setRefresh] = useState(0)
  const returns = useApi<ReturnAnalysis>(analyticsUrl('returns', { ...range, granularity: 'monthly' }), refresh)
  return <Panel title="Returns analysis" subtitle="Recorded adjustments and cancellations by invoice month." className="returns-panel">
    {returns.status === 'ready' ? <>
      <dl className="return-summary">
        <div><dt>Returned value</dt><dd>{money.format(Number(returns.data.returned_value))}</dd></div>
        <div><dt>Return lines <InfoTip text="Qualifying negative-quantity lines. These can include cancellation lines." /></dt>
          <dd>{units.format(returns.data.return_lines)}</dd></div>
        <div><dt>Cancelled lines <InfoTip text="Qualifying cancellation lines with positive or negative quantities. Counts can overlap with return lines." /></dt>
          <dd>{units.format(returns.data.cancelled_lines)}</dd></div>
      </dl>
      {returns.data.points.length
        ? <PeriodChart title="Monthly returned value" granularity={returns.data.granularity} metric="returned_value"
          points={returns.data.points.map(point => ({ period: point.period, value: Number(point.returned_value) }))} />
        : <EmptyState title="No returns recorded" description="No qualifying returns or cancellations were recorded in the selected dates." />}
    </> : <RequestState request={returns} service="Returns analysis" label="Loading returns analysis" retry={() => setRefresh(refresh + 1)} />}
  </Panel>
}

export function SalesPanel({ range }: { range: DateRange }) {
  const [refresh, setRefresh] = useState(0)
  const retry = () => setRefresh(refresh + 1)
  const overview = useApi<Overview>(analyticsUrl('overview', range), refresh)
  const daily = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'daily' }), refresh)
  const monthly = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'monthly' }), refresh)
  const [metric, setMetric] = useState<SalesMetric>('net_revenue')
  const label = chartMetrics[metric].label.toLowerCase()
  if (overview.status === 'error' && daily.status === 'error' && monthly.status === 'error') {
    return <RequestState request={overview} service="Sales analytics" retry={retry} />
  }
  if (daily.status === 'ready' && !daily.data.points.length) return <NoSales />

  return <>
    {overview.status === 'ready' ? <dl className="metrics sales-metrics">
      <MetricCard label="Net revenue" value={money.format(Number(overview.data.net_revenue))} description={overviewMetrics[0].description}
        note={money.format(Number(overview.data.gross_revenue)) + ' gross revenue'} />
      <MetricCard label="Gross units sold" value={units.format(overview.data.gross_units)} description={overviewMetrics[3].description}
        note={units.format(overview.data.net_units) + ' units after returns'} />
      <MetricCard label="Returned units" value={units.format(overview.data.returned_units)} description={overviewMetrics[4].description}
        note={money.format(Number(overview.data.returned_value)) + ' returned value'} />
      <MetricCard label="Sale lines" value={units.format(overview.data.transaction_count)}
        description="Count of qualifying sale lines. A single order can contain multiple sale lines."
        note={units.format(overview.data.order_count) + ' orders'} />
    </dl> : <RequestState request={overview} service="Sales totals" retry={retry} />}
    {daily.status === 'ready'
      ? <Trend title={'Daily ' + label} subtitle="Activity by invoice date." series={daily.data} metric={metric}
          action={<label className="analytics-select"><span>Chart metric</span>
            <select value={metric} onChange={event => setMetric(event.target.value === 'gross_units' ? 'gross_units' : 'net_revenue')}>
              <option value="net_revenue">Net revenue</option><option value="gross_units">Gross units sold</option>
            </select>
          </label>} />
      : <RequestState request={daily} service="Daily sales analytics" retry={retry} label="Loading daily sales trend" />}
    <div className="analytics-grid sales-detail-grid">
      {monthly.status === 'ready'
        ? <Trend title={'Monthly ' + label} subtitle="Activity by invoice month." series={monthly.data} metric={metric} area />
        : <RequestState request={monthly} service="Monthly sales analytics" retry={retry} label="Loading monthly sales trend" />}
      <ReturnsPanel range={range} />
    </div>
    <RankedProducts range={range} showVelocity />
  </>
}

function DemandHistory({ code, range }: { code: string; range: DateRange }) {
  const [refresh, setRefresh] = useState(0)
  const series = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'monthly', stock_code: code }), refresh)
  if (series.status !== 'ready') return <RequestState request={series} service="Product demand history"
    label="Loading product demand history" retry={() => setRefresh(refresh + 1)} />
  return <Trend title={'Monthly demand for ' + code} subtitle="Gross units from historical sales records." series={series.data} metric="gross_units" />
}

export function InventoryPanel({ range, selectedProduct, onProductChange, children }: {
  range: DateRange; selectedProduct?: string; onProductChange?: (product: string) => void; children?: ReactNode
}) {
  const [pagination, setPagination] = useState({ range, offset: 0 })
  const offset = pagination.range === range ? pagination.offset : 0
  const [selection, setSelection] = useState('')
  const [refresh, setRefresh] = useState(0)
  const products = useApi<ProductPage>(analyticsUrl('products', { ...range, sort: 'units', limit: 20, offset }), refresh)
  const selected = selectedProduct || (products.status === 'ready'
    ? (products.data.items.find(item => item.stock_code === selection) ?? products.data.items[0])?.stock_code
    : undefined)

  return <>
    {selected && <DemandHistory code={selected} range={range} />}
    {children}
    <Panel title="Product sales velocity" subtitle="Select a SKU to inspect its sales history. Units per day averages gross units sold over the covered calendar days." className="inventory-ranking">
      {products.status === 'ready' ? <>
        <ProductTable title="Product sales velocity" products={products.data} pick={onProductChange ?? setSelection} selected={selected} showVelocity />
        {products.data.total > products.data.limit && <div className="controls pagination">
          <button type="button" disabled={offset === 0}
            onClick={() => setPagination({ range, offset: offset - products.data.limit })}>Previous</button>
          <span>{offset + 1}–{offset + products.data.items.length} of {units.format(products.data.total)}</span>
          <button type="button" disabled={offset + products.data.limit >= products.data.total}
            onClick={() => setPagination({ range, offset: offset + products.data.limit })}>Next</button>
        </div>}
      </> : <RequestState request={products} service="Product sales history" retry={() => setRefresh(refresh + 1)} label="Loading product sales velocity" />}
    </Panel>
  </>
}
