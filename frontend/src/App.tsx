import { useEffect, useState } from 'react'
import { DateFilter, OverviewPanel, SalesPanel } from './analytics'
import type { DateRange } from './api'
import { checkHealth } from './health'
import { EvaluationPanel, ForecastPanel } from './forecast'
import { InventoryAnalysis } from './inventory'
import { Icon, StatusBadge } from './ui'
import { useApi } from './useApi'

const pages = [
  ['overview', 'Overview', 'Historical retail sales and product performance.'],
  ['sales', 'Sales analytics', 'Explore revenue, units sold and returns over time.'],
  ['forecast', 'Demand forecasting', 'Review observed demand and the 28-day outlook for each forecasted product.'],
  ['inventory', 'Inventory analysis', 'Use product demand to estimate reorder points and compare replenishment scenarios.'],
  ['models', 'Model evaluation', 'Compare forecasting models against held-out historical demand.'],
] as const

type Page = (typeof pages)[number][0]

const navigationGroups = [
  { label: 'Performance', ids: ['overview', 'sales'] },
  { label: 'Planning', ids: ['forecast', 'inventory'] },
  { label: 'Diagnostics', ids: ['models'] },
] as const

function currentPage(): Page {
  return pages.find(([id]) => location.hash === '#' + id)?.[0] ?? 'overview'
}

export function App() {
  const [page, setPage] = useState(currentPage)
  const [range, setRange] = useState<DateRange>({ start_date: '', end_date: '' })
  const [health, setHealth] = useState<'Checking connection' | 'Data connected' | 'Data service unavailable' | 'API unavailable'>('Checking connection')
  const [navigationOpen, setNavigationOpen] = useState(false)
  const capability = useApi<{ mode: 'demo' | 'development' }>('/api/capabilities')

  useEffect(() => {
    const navigate = () => {
      setPage(currentPage())
      setNavigationOpen(false)
      document.documentElement.scrollTop = 0
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    document.title = (pages.find(([id]) => id === page)?.[1] ?? 'Overview') + ' | RippleOps'
  }, [page])

  useEffect(() => {
    const controller = new AbortController()
    async function updateConnection() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
      try {
        await checkHealth(signal)
      } catch {
        if (!controller.signal.aborted) setHealth('API unavailable')
        return
      }
      try {
        const ready = await fetch('/api/ready', { signal })
        if (!controller.signal.aborted) setHealth(ready.ok ? 'Data connected' : 'Data service unavailable')
      } catch {
        if (!controller.signal.aborted) setHealth('Data service unavailable')
      }
    }
    void updateConnection()
    const refresh = window.setInterval(updateConnection, 30_000)
    return () => {
      window.clearInterval(refresh)
      controller.abort()
    }
  }, [])

  const [, title, description] = pages.find(([id]) => id === page) ?? pages[0]
  const group = navigationGroups.find(({ ids }) => ids.some(id => id === page))
  const showDates = page === 'overview' || page === 'sales' || page === 'inventory'
  return (
    <div className="layout">
      <a className="skip-link" href="#dashboard-content" onClick={event => {
        event.preventDefault()
        document.getElementById('dashboard-content')?.focus()
      }}>Skip to content</a>
      <header className="masthead">
        <div className="masthead-inner">
          <div className="masthead-brand">
            <a className="brand" href="#overview" onClick={() => setNavigationOpen(false)}>
              <span className="mark"><Icon name="brand" size={22} /></span>RippleOps
            </a>
            <button type="button" className="nav-toggle" aria-label="Dashboard navigation"
              aria-expanded={navigationOpen} aria-controls="dashboard-navigation"
              onClick={() => setNavigationOpen(open => !open)}><Icon name="menu" /></button>
          </div>
          <nav id="dashboard-navigation" className="masthead-nav" aria-label="Dashboard pages" data-open={navigationOpen}>
            {navigationGroups.map(({ label, ids }) => <div className="navigation-group" key={label}>
              <span>{label}</span>
              {pages.filter(([id]) => ids.some(member => member === id)).map(([id, pageLabel]) => (
                <a key={id} href={'#' + id} aria-current={page === id ? 'page' : undefined}
                onClick={event => {
                  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                  if (navigationOpen) document.getElementById('dashboard-content')?.focus({ preventScroll: true })
                  setNavigationOpen(false)
                }}>{pageLabel}</a>
              ))}
            </div>)}
          </nav>
          <div className="masthead-status">
            {capability.status === 'ready' && capability.data.mode === 'demo' && <StatusBadge tone="neutral">Read-only demo</StatusBadge>}
            <div className="connection" role="status" data-online={health === 'Data connected'}>{health}</div>
          </div>
        </div>
      </header>
      <main id="dashboard-content" tabIndex={-1}>
        <div className="workspace-path" aria-label="Current workspace">
          <span>{group?.label}</span><Icon name="chevron" size={12} /><span>{title}</span>
        </div>
        <header className="page-header">
          <h1>{title}</h1>
          <p>{description}</p>
        </header>
        {showDates && <DateFilter range={range} change={setRange} />}
        {page === 'overview' && <OverviewPanel range={range} />}
        {page === 'sales' && <SalesPanel range={range} />}
        {page === 'inventory' && <InventoryAnalysis range={range} />}
        {page === 'forecast' && <ForecastPanel />}
        {page === 'models' && <EvaluationPanel />}
      </main>
    </div>
  )
}
