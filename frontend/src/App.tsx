import { useEffect, useState } from 'react'
import { DateFilter, InventoryPanel, OverviewPanel, SalesPanel } from './analytics'
import type { DateRange } from './api'
import { checkHealth } from './health'
import { EvaluationPanel, ForecastPanel } from './forecast'
import { InventoryPlanner } from './inventory'

const pages = [
  ['overview', 'Overview', 'Track historical sales, orders, and top products.'],
  ['sales', 'Sales analytics', 'Compare revenue and units sold by day and month.'],
  ['forecast', 'Demand forecasting', 'Review future demand after a forecasting model is trained.'],
  ['inventory', 'Inventory analysis', 'Review product sales velocity and historical demand.'],
  ['models', 'Model evaluation', 'Compare forecast performance on held-out time periods.'],
] as const

type Page = (typeof pages)[number][0]

function currentPage(): Page {
  return pages.find(([id]) => location.hash === '#' + id)?.[0] ?? 'overview'
}

export function App() {
  const [page, setPage] = useState(currentPage)
  const [range, setRange] = useState<DateRange>({ start_date: '', end_date: '' })
  const [health, setHealth] = useState<'Checking API' | 'API online' | 'Data service unavailable' | 'API unavailable'>('Checking API')

  useEffect(() => {
    const navigate = () => setPage(currentPage())
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    async function updateConnection() {
      try {
        await checkHealth(signal)
      } catch {
        if (!controller.signal.aborted) setHealth('API unavailable')
        return
      }
      try {
        const ready = await fetch('/api/ready', { signal })
        if (!controller.signal.aborted) setHealth(ready.ok ? 'API online' : 'Data service unavailable')
      } catch {
        if (!controller.signal.aborted) setHealth('Data service unavailable')
      }
    }
    void updateConnection()
    return () => controller.abort()
  }, [])

  const section = pages.find(([id]) => id === page)
  return (
    <div className="layout">
      <aside>
        <a className="brand" href="#overview"><span className="mark" aria-hidden="true">R</span>RippleOps</a>
        <nav aria-label="Dashboard pages">
          {pages.map(([id, label]) => (
            <a key={id} href={'#' + id} aria-current={page === id ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
        <div className="connection" role="status" data-online={health === 'API online'}>{health}</div>
      </aside>
      <main>
        <header><div><h1>{section?.[1]}</h1><p>{section?.[2]}</p></div></header>
        {(page === 'overview' || page === 'sales' || page === 'inventory') && <DateFilter range={range} change={setRange} />}
        {page === 'overview' && <OverviewPanel range={range} />}
        {page === 'sales' && <SalesPanel range={range} />}
        {page === 'inventory' && <>
          <InventoryPanel key={range.start_date + '/' + range.end_date} range={range} />
          <InventoryPlanner />
        </>}
        {page === 'forecast' && <ForecastPanel />}
        {page === 'models' && <EvaluationPanel />}
      </main>
    </div>
  )
}
