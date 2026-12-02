import { useState, type ReactNode } from 'react'
import { analyticsUrl, type DateRange, type Granularity, type Overview, type ProductPage, type SalesSeries } from './api'
import { useApi, type ApiState } from './useApi'

const units = new Intl.NumberFormat('en-GB')
const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })
const velocity = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const emptyRange = { start_date: '', end_date: '' }
type Metric = 'net_revenue' | 'gross_units'

export function DateFilter({ range, change }: { range: DateRange; change: (range: DateRange) => void }) {
  const [draft, setDraft] = useState(range)
  return (
    <form className="panel filters" aria-label="Sales date range" onSubmit={event => {
      event.preventDefault()
      change(draft)
    }}>
      <label>Start date<input type="date" value={draft.start_date} max={draft.end_date || undefined}
        onChange={event => setDraft({ ...draft, start_date: event.target.value })} /></label>
      <label>End date<input type="date" value={draft.end_date} min={draft.start_date || undefined}
        onChange={event => setDraft({ ...draft, end_date: event.target.value })} /></label>
      <button type="submit">Apply dates</button>
      <button type="button" onClick={() => { setDraft(emptyRange); change(emptyRange) }}>Clear dates</button>
    </form>
  )
}

function Pending({ requests }: { requests: ApiState<unknown>[] }) {
  const error = requests.find(request => request.status === 'error')
  return error
    ? <p className="panel" role="alert">{error.message}</p>
    : <p className="panel" role="status">Loading sales data…</p>
}

function Empty() {
  return <p className="panel empty">No sales activity is available for this date range.</p>
}

function Metrics({ values }: { values: [string, string][] }) {
  return <dl className="metrics">
    {values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
}

function periodIndex(period: string, granularity: Granularity) {
  if (granularity === 'daily') return Date.parse(period) / 86_400_000
  const [year, month] = period.split('-').map(Number)
  return year * 12 + month
}

function Trend({ title, series, metric }: { title: string; series: SalesSeries; metric: Metric }) {
  const { points, granularity } = series
  if (!points.length) return <section className="panel"><h2>{title}</h2><p className="empty">No activity in this period.</p></section>

  const firstPeriod = points[0].period
  const lastPeriod = points[points.length - 1].period
  const firstIndex = periodIndex(firstPeriod, granularity)
  const periods = periodIndex(lastPeriod, granularity) - firstIndex + 1
  const values = points.map(point => Number(point[metric]))
  const minimum = Math.min(0, ...values)
  const maximum = Math.max(0, ...values)
  const span = maximum - minimum || 1
  const baseline = (0 - minimum) / span * 100
  const format = metric === 'net_revenue' ? money : units
  return (
    <section className="panel">
      <h2>{title}</h2>
      <div className="trend" aria-hidden="true">
        <div className="trend-scale"><span>{format.format(maximum)}</span><span>{format.format(minimum)}</span></div>
        <div className="trend-plot" style={{ gridTemplateColumns: `repeat(${periods}, minmax(0, 1fr))` }}>
          <div className="trend-zero" style={{ bottom: baseline + '%' }} />
          {points.map((point, index) => {
            const value = values[index]
            return <div key={point.period} className="trend-slot" style={{ gridColumn: periodIndex(point.period, granularity) - firstIndex + 1 }}>
              <div className="trend-bar" data-negative={value < 0}
                title={point.period + ' · ' + format.format(value)}
                style={{ bottom: Math.min(baseline, (value - minimum) / span * 100) + '%', height: Math.abs(value) / span * 100 + '%' }} />
            </div>
          })}
        </div>
      </div>
      <div className="trend-dates"><span>{firstPeriod}</span>{lastPeriod !== firstPeriod && <span>{lastPeriod}</span>}</div>
      <details>
        <summary>View data for {title.toLowerCase()}</summary>
        <div className="table-wrap"><table aria-label={title}>
          <thead><tr><th scope="col">Period starting</th><th scope="col">{metric === 'net_revenue' ? 'Net revenue' : 'Gross units sold'}</th></tr></thead>
          <tbody>{points.map((point, index) => <tr key={point.period}><th scope="row">{point.period}</th><td>{format.format(values[index])}</td></tr>)}</tbody>
        </table></div>
      </details>
    </section>
  )
}

function ProductTable({ title, products, pick, selected, children }: {
  title: string
  products: ProductPage
  pick?: (code: string) => void
  selected?: string
  children?: ReactNode
}) {
  return <section className="panel">
    <h2>{title}</h2>
    {products.items.length ? <div className="table-wrap">
      <table aria-label={title}>
        <thead><tr><th scope="col">Product</th><th scope="col">Gross units sold</th><th scope="col">Returned units</th>
          {pick ? <th scope="col">Units per day</th> : <th scope="col">Gross revenue</th>}</tr></thead>
        <tbody>{products.items.map(product => (
          <tr key={product.stock_code}>
            <th scope="row">
              {pick
                ? <button type="button" className="product-pick" aria-pressed={selected === product.stock_code}
                    onClick={() => pick(product.stock_code)}>{product.description || product.stock_code}</button>
                : product.description || product.stock_code}
              {product.description && <small className="product-code">{product.stock_code}</small>}
            </th>
            <td>{units.format(product.gross_units)}</td><td>{units.format(product.returned_units)}</td>
            {pick ? <td>{velocity.format(Number(product.units_per_day))}</td> : <td>{money.format(Number(product.gross_revenue))}</td>}
          </tr>
        ))}</tbody>
      </table>
    </div> : <p className="empty">No products in this date range.</p>}
    {children}
  </section>
}

export function OverviewPanel({ range }: { range: DateRange }) {
  const overview = useApi<Overview>(analyticsUrl('overview', range))
  const sales = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'monthly' }))
  const [sort, setSort] = useState<'units' | 'revenue'>('units')
  const products = useApi<ProductPage>(analyticsUrl('products', { ...range, sort, limit: 5 }))
  if (overview.status !== 'ready' || sales.status !== 'ready') return <Pending requests={[overview, sales]} />
  if (!sales.data.points.length) return <Empty />
  const totals = overview.data
  return <>
    <Metrics values={[
      ['Gross revenue', money.format(Number(totals.gross_revenue))],
      ['Net revenue', money.format(Number(totals.net_revenue))],
      ['Gross units sold', units.format(totals.gross_units)],
      ['Orders', units.format(totals.order_count)],
      ['Products', units.format(totals.product_count)],
    ]} />
    <Trend title="Monthly sales trend" series={sales.data} metric="net_revenue" />
    <div className="controls"><label>Rank products by <select value={sort} onChange={event => setSort(event.target.value === 'revenue' ? 'revenue' : 'units')}>
      <option value="units">Units sold</option><option value="revenue">Gross revenue</option>
    </select></label></div>
    {products.status === 'ready' ? <ProductTable title="Top products" products={products.data} /> : <Pending requests={[products]} />}
  </>
}

export function SalesPanel({ range }: { range: DateRange }) {
  const overview = useApi<Overview>(analyticsUrl('overview', range))
  const daily = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'daily' }))
  const monthly = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'monthly' }))
  const [metric, setMetric] = useState<Metric>('net_revenue')
  if (overview.status !== 'ready' || daily.status !== 'ready' || monthly.status !== 'ready') return <Pending requests={[overview, daily, monthly]} />
  if (!daily.data.points.length) return <Empty />
  const totals = overview.data
  const label = metric === 'net_revenue' ? 'net revenue' : 'gross units sold'
  return <>
    <Metrics values={[
      ['Gross revenue', money.format(Number(totals.gross_revenue))],
      ['Returned value', money.format(Number(totals.returned_value))],
      ['Net revenue', money.format(Number(totals.net_revenue))],
      ['Gross units sold', units.format(totals.gross_units)],
      ['Returned units', units.format(totals.returned_units)],
      ['Net units', units.format(totals.net_units)],
      ['Sale lines', units.format(totals.transaction_count)],
    ]} />
    <div className="controls"><label>Chart metric <select value={metric} onChange={event => setMetric(event.target.value === 'gross_units' ? 'gross_units' : 'net_revenue')}>
      <option value="net_revenue">Net revenue</option><option value="gross_units">Gross units sold</option>
    </select></label></div>
    <Trend title={'Daily ' + label} series={daily.data} metric={metric} />
    <Trend title={'Monthly ' + label} series={monthly.data} metric={metric} />
  </>
}

function DemandHistory({ code, range }: { code: string; range: DateRange }) {
  const series = useApi<SalesSeries>(analyticsUrl('sales', { ...range, granularity: 'monthly', stock_code: code }))
  if (series.status !== 'ready') return <Pending requests={[series]} />
  return <Trend title={'Monthly demand for ' + code} series={series.data} metric="gross_units" />
}

export function InventoryPanel({ range }: { range: DateRange }) {
  const [offset, setOffset] = useState(0)
  const [selection, setSelection] = useState('')
  const products = useApi<ProductPage>(analyticsUrl('products', { ...range, sort: 'units', limit: 20, offset }))
  const selected = products.status === 'ready'
    ? (products.data.items.find(item => item.stock_code === selection) ?? products.data.items[0])?.stock_code
    : undefined
  return <>
    <p className="panel empty">Inventory quantities are unavailable. Stock levels require inventory data.</p>
    {products.status === 'ready'
      ? <ProductTable title="Product sales velocity" products={products.data} pick={setSelection} selected={selected}>
          {products.data.total > products.data.limit && <div className="controls pagination">
            <button type="button" disabled={offset === 0} onClick={() => setOffset(offset - products.data.limit)}>Previous</button>
            <span>{offset + 1}–{offset + products.data.items.length} of {units.format(products.data.total)}</span>
            <button type="button" disabled={offset + products.data.limit >= products.data.total}
              onClick={() => setOffset(offset + products.data.limit)}>Next</button>
          </div>}
        </ProductTable>
      : <Pending requests={[products]} />}
    {selected && <DemandHistory code={selected} range={range} />}
  </>
}
