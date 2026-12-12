import { useState, type PointerEvent, type ReactNode } from 'react'
import {
  analyticsUrl, type DateRange, type Granularity, type Overview, type ProductPage,
  type ReturnAnalysis, type SalesCoverage, type SalesPoint, type SalesSeries,
} from './api'
import { aggregateSalesWeeks, dayMilliseconds, fixedMoney, salesAmountScale, salesWeekIndex, salesWeekStart } from './salesPeriods'
import { EmptyState, ErrorState, Icon, InfoTip, LoadingState, MetricCard, Panel } from './ui'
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
const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const emptyRange = { start_date: '', end_date: '' }
type SalesMetric = 'net_revenue' | 'gross_units'
type ProductSort = 'units' | 'revenue'
type ChartGranularity = Granularity | 'weekly'
type ChartPoint = { period: string; value: number; sales?: SalesPoint }

const chartMetrics = {
  net_revenue: { label: 'Net revenue', format: money, axis: shortMoney },
  gross_units: { label: 'Gross units sold', format: units, axis: shortUnits },
  returned_value: { label: 'Returned value', format: money, axis: shortMoney },
}
const salesAggregations = {
  daily: { label: 'Daily', description: 'Activity by invoice date.' },
  weekly: { label: 'Weekly', description: 'Weeks start on Monday and include dates in the reporting period.' },
  monthly: { label: 'Monthly', description: 'Activity by invoice month.' },
} satisfies Record<ChartGranularity, { label: string; description: string }>

export function DateFilter({ range, change }: { range: DateRange; change: (range: DateRange) => void }) {
  const [draft, setDraft] = useState(range)
  const start = range.start_date && dateLabel.format(new Date(range.start_date))
  const end = range.end_date && dateLabel.format(new Date(range.end_date))
  const applied = start && end ? dateRangeLabel(range.start_date, range.end_date)
    : start ? 'From ' + start : end ? 'Through ' + end : 'All available dates'
  return (
    <form className="date-filter" aria-label="Sales date range" onSubmit={event => {
      event.preventDefault()
      change(draft)
    }}>
      <div className="date-filter-period">
        <span>Reporting period</span>
        <strong>{applied}</strong>
      </div>
      <div className="filters date-filter-controls">
        <label>Start date<input type="date" value={draft.start_date} max={draft.end_date || undefined}
          onChange={event => setDraft({ ...draft, start_date: event.target.value })} /></label>
        <label>End date<input type="date" value={draft.end_date} min={draft.start_date || undefined}
          onChange={event => setDraft({ ...draft, end_date: event.target.value })} /></label>
        <button type="submit">Apply dates</button>
        <button type="button" disabled={!draft.start_date && !draft.end_date && !range.start_date && !range.end_date}
          onClick={() => { setDraft(emptyRange); change(emptyRange) }}>Clear dates</button>
      </div>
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

function periodIndex(period: string, granularity: ChartGranularity) {
  if (granularity === 'daily') return Date.parse(period) / dayMilliseconds
  if (granularity === 'weekly') return salesWeekIndex(period)
  const [year, month] = period.split('-').map(Number)
  return year * 12 + month - 1
}

function periodDate(index: number, granularity: ChartGranularity) {
  if (granularity === 'daily') return new Date(index * dayMilliseconds)
  if (granularity === 'weekly') return salesWeekStart(index)
  return new Date(Date.UTC(Math.floor(index / 12), index % 12, 1))
}

function chartPeriodLabel(period: string, granularity: ChartGranularity) {
  const date = new Date(period)
  if (granularity === 'monthly') return monthLabel.format(date)
  return (granularity === 'weekly' ? 'Week of ' : '') + dateLabel.format(date)
}

function dateRangeLabel(start: string, end: string) {
  return dateLabel.formatRange(new Date(start), new Date(end))
}

function monthEnd(period: string) {
  const next = periodDate(periodIndex(period, 'monthly') + 1, 'monthly')
  return new Date(next.getTime() - dayMilliseconds).toISOString().slice(0, 10)
}

function partialMonthLabels(range: DateRange, coverage: SalesCoverage) {
  const start = range.start_date > coverage.start_date ? range.start_date : coverage.start_date
  const end = range.end_date && range.end_date < coverage.end_date ? range.end_date : coverage.end_date
  if (start > end) return []

  const boundaries = [...new Set([periodIndex(start, 'monthly'), periodIndex(end, 'monthly')])]
  return boundaries.flatMap(month => {
    const first = periodDate(month, 'monthly').toISOString().slice(0, 10)
    const last = new Date(periodDate(month + 1, 'monthly').getTime() - dayMilliseconds).toISOString().slice(0, 10)
    return start > first || end < last
      ? [dateRangeLabel(start > first ? start : first, end < last ? end : last)]
      : []
  })
}

function completeMonthPair(points: SalesPoint[], range: DateRange, coverage: SalesCoverage) {
  const start = range.start_date > coverage.start_date ? range.start_date : coverage.start_date
  const end = range.end_date && range.end_date < coverage.end_date ? range.end_date : coverage.end_date
  const complete = points.filter(point => point.period >= start && monthEnd(point.period) <= end)
  for (let index = complete.length - 1; index > 0; index--) {
    const [prior, current] = [complete[index - 1], complete[index]]
    if (periodIndex(current.period, 'monthly') === periodIndex(prior.period, 'monthly') + 1) return { prior, current }
  }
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

function PeriodChart({ title, granularity, points, metric, area = false, note, explore = false }: {
  title: string
  granularity: ChartGranularity
  points: ChartPoint[]
  metric: keyof typeof chartMetrics
  area?: boolean
  note?: string
  explore?: boolean
}) {
  const [hover, setHover] = useState<number>()
  const [keyboard, setKeyboard] = useState<number>()
  const [inspected, setInspected] = useState('')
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
  const selected = positions.find(point => point.index === (hover ?? keyboard)) ??
    positions.find(point => point.period === inspected)
  const thisPeriod = granularity === 'monthly' ? monthTick : dayTick
  const tickCount = Math.min(slots, 6)
  const tickIndices = Array.from({ length: tickCount }, (_, i) => first + Math.round(i * (slots - 1) / Math.max(1, tickCount - 1)))
  const barWidth = Math.min(76, 700 / slots)
  const segments: (typeof positions)[] = []
  if (area) positions.forEach((point, index) => {
    if (index === 0 || point.index > positions[index - 1].index + 1) segments.push([])
    segments[segments.length - 1].push(point)
  })
  const inspectRevenue = explore && metric === 'net_revenue'
  const peak = inspectRevenue ? points.reduce((highest, point) => point.value > highest.value ? point : highest) : undefined
  const negatives = inspectRevenue ? points.filter(point => point.value < 0) : []
  const selectedDate = selected ? chartPeriodLabel(selected.period, granularity) : ''
  const tooltipMetrics = selected?.sales ? [
    ['Net revenue', money.format(Number(selected.sales.net_revenue))],
    ['Units sold', units.format(selected.sales.gross_units)],
    ['Returned units', units.format(selected.sales.returned_units)],
    ['Returned value', money.format(Number(selected.sales.returned_value))],
  ] : selected ? [[label, format.format(selected.value)]] : []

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
      <div className="sales-chart-plot" role="group" aria-label={title + ' chart'} tabIndex={0}
        aria-description="Use the arrow keys to inspect recorded periods. Home and End jump to the first and last."
        onFocus={() => { setHover(undefined); setKeyboard(selected?.index ?? first) }}
        onBlur={() => { setKeyboard(undefined); setHover(undefined) }}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return
          event.preventDefault()
          setHover(undefined)
          if (event.key === 'Escape') {
            setKeyboard(undefined)
            setInspected('')
            return
          }
          const active = Math.max(0, positions.findIndex(point => point.index === selected?.index))
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? positions.length - 1
            : Math.max(0, Math.min(positions.length - 1, active + (event.key === 'ArrowLeft' ? -1 : 1)))
          setKeyboard(positions[next].index)
        }}>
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
        {area && selected && <span className="plot-marker" aria-hidden="true"
          style={{ left: x(selected.index) / 10 + '%', top: y(selected.value) / 2.4 + '%' }} />}
        {selected && <div className="sales-chart-tooltip" data-side={x(selected.index) > 500 ? 'start' : 'end'}>
          <strong>{selectedDate}</strong>
          <dl>{tooltipMetrics.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        </div>}
        <span className="chart-announcement" aria-live="polite">
          {selected && hover === undefined && (keyboard !== undefined || inspected)
            ? [selectedDate, ...tooltipMetrics.map(([name, value]) => name + ' ' + value)].join('. ') : ''}
        </span>
      </div>
      <div className="sales-chart-dates" aria-hidden="true">
        {tickIndices.map(index => <span key={index} style={{ left: 'clamp(20px, ' + x(index) / 10 + '%, calc(100% - 20px))' }}>
          {thisPeriod.format(periodDate(index, granularity))}
        </span>)}
      </div>
    </div>
    {peak && <div className="chart-inspection">
      <label className="analytics-select">Inspect revenue period
        <select value={inspected} onChange={event => { setHover(undefined); setInspected(event.target.value) }}>
          <option value="">Choose a period</option>
          <option value={peak.period}>Highest net revenue · {chartPeriodLabel(peak.period, granularity)} · {money.format(peak.value)}</option>
          {negatives.filter(point => point.period !== peak.period).map(point =>
            <option key={point.period} value={point.period}>
              {chartPeriodLabel(point.period, granularity)} · {money.format(point.value)}
            </option>)}
        </select>
      </label>
      {negatives.length > 0 && <span>{units.format(negatives.length)} {negatives.length === 1 ? 'period' : 'periods'} below zero</span>}
    </div>}
    <div className="sales-chart-footer">
      {note && <p className="sales-chart-note">{note}</p>}
      <details className="sales-chart-data">
        <summary>View chart data</summary>
        <div className="table-wrap" tabIndex={0} role="region" aria-label={title + ' data'}><table aria-label={title}>
          <thead><tr><th scope="col">Period starting</th><th scope="col">{label}</th></tr></thead>
          <tbody>{points.map(point => <tr key={point.period}><th scope="row">{point.period}</th><td>{format.format(point.value)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </div>
  </>
}

function Trend({ title, subtitle, series, metric, area }: {
  title: string; subtitle?: string; series: SalesSeries; metric: SalesMetric; area?: boolean
}) {
  return <Panel title={title} subtitle={subtitle} className="sales-trend-panel">
    <PeriodChart title={title} granularity={series.granularity} metric={metric} area={area}
      points={series.points.map(point => ({ period: point.period, value: Number(point[metric]) }))} />
  </Panel>
}

function ProductTable({ title, products, showVelocity, pick, selected, sort }: {
  title: string; products: ProductPage; showVelocity?: boolean; pick?: (code: string) => void; selected?: string; sort?: ProductSort
}) {
  if (!products.items.length) return <EmptyState title="No ranked products"
    description="The selected dates have no qualifying product activity." />

  return <div className="table-wrap" tabIndex={0} role="region" aria-label={title + ' table'}>
    <table aria-label={title} className="product-ranking" data-rank-by={sort}>
      <thead><tr>
        <th scope="col" className="rank-cell">Rank</th><th scope="col">Product</th>
        <th scope="col" aria-sort={sort === 'units' ? 'descending' : undefined}>Gross units sold</th>
        <th scope="col" aria-sort={sort === 'revenue' ? 'descending' : undefined}>Gross revenue</th>
        <th scope="col">Returned units</th>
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

function useProductRanking(range: DateRange, limit: number) {
  const [sort, setSort] = useState<ProductSort>('units')
  const [refresh, setRefresh] = useState(0)
  const products = useApi<ProductPage>(analyticsUrl('products', { ...range, sort, limit }), refresh)
  return { sort, setSort, products, retry: () => setRefresh(value => value + 1) }
}

function RankedProducts({ ranking, showVelocity = false }: {
  ranking: ReturnType<typeof useProductRanking>; showVelocity?: boolean
}) {
  const { sort, setSort, products, retry } = ranking
  const title = showVelocity ? 'Product rankings and sales velocity' : 'Top products'
  return <Panel title={title} className="rankings-panel" subtitle={showVelocity ? 'Units per day averages gross units sold over the covered calendar days.' : undefined}
    action={<label className="analytics-select"><span>Rank by</span>
      <select value={sort} onChange={event => setSort(event.target.value === 'revenue' ? 'revenue' : 'units')}>
        <option value="units">Units sold</option><option value="revenue">Gross revenue</option>
      </select>
    </label>}>
    {products.status === 'ready'
      ? <ProductTable title={title} products={products.data} showVelocity={showVelocity} sort={sort} />
      : <RequestState request={products} service="Product rankings" label="Loading product rankings" retry={retry} />}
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

type ExecutiveProps = {
  totals: Overview
  range: DateRange
  sales?: SalesSeries
  ranking: ReturnType<typeof useProductRanking>
}

function changeLabel(current: number, prior: number, formatter: Intl.NumberFormat) {
  const change = Number((current - prior).toFixed(4))
  if (change === 0) return 'No change'
  return formatter.format(Math.abs(change)) + (change > 0 ? ' higher' : ' lower')
}

function OrdersInsight({ count, comparison, status }: {
  count: number; comparison?: number; status?: 'loading' | 'error'
}) {
  return <div><dt>Orders in selected dates</dt>
    <dd>{comparison !== undefined ? changeLabel(count, comparison, units) + ' vs prior period'
      : units.format(count) + ' distinct sales invoices in this selection'}
      {status === 'loading' && <small role="status">Loading monthly order comparison…</small>}
      {status === 'error' && <small>Monthly order comparison unavailable</small>}
    </dd></div>
}

function MonthlyOrdersInsight({ pair, total }: {
  pair: NonNullable<ReturnType<typeof completeMonthPair>>; total: number
}) {
  const prior = useApi<Overview>(analyticsUrl('overview', {
    start_date: pair.prior.period, end_date: monthEnd(pair.prior.period),
  }))
  const current = useApi<Overview>(analyticsUrl('overview', {
    start_date: pair.current.period, end_date: monthEnd(pair.current.period),
  }))
  if (prior.status !== 'ready' || current.status !== 'ready') {
    return <OrdersInsight count={total} status={prior.status === 'error' || current.status === 'error' ? 'error' : 'loading'} />
  }
  return <div><dt>Orders in compared months</dt>
    <dd>{changeLabel(current.data.order_count, prior.data.order_count, units)}
      <small>{units.format(current.data.order_count)} vs {units.format(prior.data.order_count)} orders</small>
    </dd></div>
}

type ProductInsightWindow = DateRange & { currentStart: string; granularity: Granularity }

function ProductChange({ stockCode, sort, window }: {
  stockCode: string; sort: ProductSort; window: ProductInsightWindow
}) {
  const { currentStart, ...query } = window
  const series = useApi<SalesSeries>(analyticsUrl('sales', { ...query, stock_code: stockCode }))
  if (series.status === 'loading') return <small role="status">Loading product comparison…</small>
  if (series.status === 'error') return <small>Product comparison unavailable</small>
  let prior = 0
  let current = 0
  for (const point of series.data.points) {
    const value = sort === 'units' ? point.gross_units : fixedMoney(point.gross_revenue)
    if (point.period < currentStart) prior += value
    else current += value
  }
  const compared = sort === 'units' ? changeLabel(current, prior, units)
    : changeLabel(current / salesAmountScale, prior / salesAmountScale, money)
  return <small>{sort === 'units' ? 'Units sold' : 'Gross revenue'} in compared periods: {compared}</small>
}

function BusinessInsights({ totals, range, sales, ranking, comparison, comparisonRange }: ExecutiveProps & {
  comparison?: Overview
  comparisonRange?: DateRange
}) {
  const pair = sales && totals.coverage ? completeMonthPair(sales.points, range, totals.coverage) : undefined
  const current = comparison ? totals : pair?.current
  const prior = comparison ?? pair?.prior
  const context = comparison && comparisonRange
    ? 'Selected dates vs ' + dateRangeLabel(comparisonRange.start_date, comparisonRange.end_date)
    : pair ? monthLabel.format(new Date(pair.current.period)) + ' vs ' + monthLabel.format(new Date(pair.prior.period)) : undefined
  const leader = ranking.products.status === 'ready' ? ranking.products.data.items[0] : undefined
  let productWindow: ProductInsightWindow | undefined
  if (comparison && comparisonRange && totals.coverage) {
    productWindow = {
      start_date: comparisonRange.start_date, end_date: range.end_date || totals.coverage.end_date,
      currentStart: range.start_date || totals.coverage.start_date, granularity: 'daily',
    }
  } else if (pair && !comparisonRange) {
    productWindow = {
      start_date: pair.prior.period, end_date: monthEnd(pair.current.period),
      currentStart: pair.current.period, granularity: 'monthly',
    }
  }

  return <section className="business-insights" aria-label="Business insights">
    <div className="business-insights-heading">
      <h3>Business insights</h3>{context && <p>Compared periods · {context}</p>}
    </div>
    <dl>
      <div><dt>Net revenue</dt>
        <dd>{current && prior
          ? changeLabel(Number(current.net_revenue), Number(prior.net_revenue), money)
          : 'No comparable revenue period'}</dd></div>
      <div><dt>Returns booked</dt>
        <dd>{current && prior
          ? changeLabel(Number(current.returned_value), Number(prior.returned_value), money)
          : money.format(Number(totals.returned_value)) + ' in this selection'}</dd></div>
      {pair && !comparisonRange ? <MonthlyOrdersInsight pair={pair} total={totals.order_count} />
        : <OrdersInsight count={totals.order_count} comparison={comparison?.order_count} />}
      <div><dt>{ranking.sort === 'units' ? 'Top product by units' : 'Top product by revenue'}</dt>
        <dd>{leader ? <>{leader.description || leader.stock_code}
          <small>{ranking.sort === 'units' ? units.format(leader.gross_units) + ' units' : money.format(Number(leader.gross_revenue))} in selected dates</small>
          {productWindow && <ProductChange stockCode={leader.stock_code} sort={ranking.sort} window={productWindow} />}</>
          : ranking.products.status === 'loading' ? 'Loading ranking…' : 'No product ranking available'}</dd></div>
    </dl>
  </section>
}

function ComparedOverview({ comparisonRange, ...overview }: ExecutiveProps & { comparisonRange: DateRange }) {
  const previous = useApi<Overview>(analyticsUrl('overview', comparisonRange))
  const comparison = previous.status === 'ready' ? previous.data : undefined
  return <>
    <OverviewMetrics totals={overview.totals} comparison={comparison} />
    {comparison
      ? <p className="comparison-window">Prior period · {dateRangeLabel(comparisonRange.start_date, comparisonRange.end_date)}. Percentage comparisons require a positive prior value.</p>
      : previous.status === 'error' && <p className="comparison-window">The prior period could not be loaded.</p>}
    <BusinessInsights {...overview} comparison={comparison} comparisonRange={comparisonRange} />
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
  const incompleteFinalMonth = coverage && coverage.end_date < monthEnd(coverage.end_date)

  return <Panel title="Data coverage" className="coverage-panel" subtitle="Historical records">
    {request.status !== 'ready'
      ? <RequestState request={request} service="Historical coverage" retry={retry} label="Loading historical coverage" />
      : coverage ? <>
        <dl className="coverage-list">
          <div><dt>Available history</dt><dd>{dateRangeLabel(coverage.start_date, coverage.end_date)}</dd></div>
          <div><dt>Days with recorded activity</dt><dd>{units.format(coverage.active_days)}</dd></div>
          {validSelection && (range.start_date || range.end_date) &&
            <div><dt>Covered selection</dt><dd>{dateRangeLabel(selectedStart, selectedEnd)}</dd></div>}
        </dl>
        {incompleteFinalMonth && <p className="coverage-cutoff">
          {monthLabel.format(new Date(coverage.end_date))} is incomplete. The historical dataset ends on {dateLabel.format(new Date(coverage.end_date))}.
        </p>}
      </> : <EmptyState title="Sales history is empty" description="The analytics service has no imported transactions." />}
    {recent.length > 0 && <>
      <h3>Net revenue by recorded month</h3>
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
  const ranking = useProductRanking(range, 5)
  const coverage = overview.status === 'ready' ? overview.data.coverage : null
  const comparisonRange = previousWindow(range, coverage)
  const partialMonths = coverage ? partialMonthLabels(range, coverage) : []
  const executive = overview.status === 'ready'
    ? { totals: overview.data, range, sales: sales.status === 'ready' ? sales.data : undefined, ranking }
    : undefined

  if (overview.status === 'error' && sales.status === 'error') {
    return <RequestState request={overview} service="Sales overview" retry={retry} />
  }
  if (sales.status === 'ready' && !sales.data.points.length) return <>
    <NoSales />
    <CoveragePanel request={overview} range={range} retry={retry} />
  </>

  return <>
    <section className="panel executive-summary" aria-label="Sales performance">
      <h2>Sales performance</h2>
      {executive
        ? comparisonRange ? <ComparedOverview {...executive} comparisonRange={comparisonRange} /> : <>
          <OverviewMetrics totals={executive.totals} />
          <BusinessInsights {...executive} />
        </>
        : <RequestState request={overview} service="Sales overview" retry={retry} />}
    </section>
    <div className="analytics-grid overview-grid">
      <Panel title="Monthly sales trend" className="overview-report"
        action={<a className="report-link" href="#sales">Sales report <Icon name="chevron" size={14} /></a>}>
        {sales.status === 'ready'
          ? <PeriodChart title="Monthly sales trend" granularity={sales.data.granularity} metric="net_revenue" area
              note={partialMonths.length ? 'Partial month coverage: ' + partialMonths.join(', ') : undefined}
              points={sales.data.points.map(point => ({ period: point.period, value: Number(point.net_revenue) }))} />
          : <RequestState request={sales} service="Monthly sales trend" retry={retry} label="Loading monthly sales trend" />}
      </Panel>
      <CoveragePanel request={overview} range={range} sales={sales.status === 'ready' ? sales.data : undefined} retry={retry} />
    </div>
    <RankedProducts ranking={ranking} />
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
  const ranking = useProductRanking(range, 10)
  const [metric, setMetric] = useState<SalesMetric>('net_revenue')
  const [aggregation, setAggregation] = useState<ChartGranularity>('daily')
  const label = chartMetrics[metric].label.toLowerCase()
  if (overview.status === 'error' && daily.status === 'error' && monthly.status === 'error') {
    return <RequestState request={overview} service="Sales analytics" retry={retry} />
  }
  if (daily.status === 'ready' && monthly.status === 'ready' && !daily.data.points.length && !monthly.data.points.length) return <NoSales />
  const trend = aggregation === 'monthly' ? monthly : daily
  const chartTitle = salesAggregations[aggregation].label + ' ' + label
  const chartPoints = trend.status === 'ready'
    ? (aggregation === 'weekly' ? aggregateSalesWeeks(trend.data.points) : trend.data.points)
    : []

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
    <Panel title={chartTitle} subtitle={salesAggregations[aggregation].description} className="sales-trend-panel daily-sales-panel"
      action={<div className="sales-chart-controls">
        <label className="analytics-select">Chart aggregation
          <select value={aggregation} onChange={event => setAggregation(event.target.value as ChartGranularity)}>
            <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </label>
        <label className="analytics-select"><span>Chart metric</span>
            <select value={metric} onChange={event => setMetric(event.target.value === 'gross_units' ? 'gross_units' : 'net_revenue')}>
              <option value="net_revenue">Net revenue</option><option value="gross_units">Gross units sold</option>
            </select>
        </label>
      </div>}>
      {trend.status === 'ready'
        ? <PeriodChart key={aggregation + metric} title={chartTitle} granularity={aggregation} metric={metric} explore
          area={aggregation === 'monthly'} points={chartPoints.map(point => ({ period: point.period, value: Number(point[metric]), sales: point }))} />
        : <RequestState request={trend} service={chartTitle} retry={retry} label="Loading sales trend" />}
    </Panel>
    <div className="analytics-grid sales-detail-grid" data-monthly-primary={aggregation === 'monthly'}>
      {aggregation !== 'monthly' && (monthly.status === 'ready'
        ? <Trend title={'Monthly ' + label} subtitle="Activity by invoice month." series={monthly.data} metric={metric} area />
        : <RequestState request={monthly} service="Monthly sales analytics" retry={retry} label="Loading monthly sales trend" />)}
      <ReturnsPanel range={range} />
    </div>
    <RankedProducts ranking={ranking} showVelocity />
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
        <ProductTable title="Product sales velocity" products={products.data} pick={onProductChange ?? setSelection} selected={selected} showVelocity sort="units" />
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
