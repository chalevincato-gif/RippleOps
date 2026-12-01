import { useEffect, useState } from 'react'
import { pages, panels, type Page } from './demo'
import { checkHealth } from './health'

function currentPage(): Page {
  return pages.find(([id]) => location.hash === '#' + id)?.[0] ?? 'overview'
}

function WeeklyChart({ title, labels, values }: { title: string; labels: string[]; values: number[] }) {
  const ceiling = Math.ceil(Math.max(...values) / 100) * 100
  return (
    <section className="panel">
      <h2>{title}</h2>
      <ul className="chart">
        {values.map((value, index) => (
          <li key={labels[index]}>
            <div className="track">
              <div className="bar" style={{ height: (value / ceiling * 100) + '%' }}>
                <span>{value}</span>
              </div>
            </div>
            <div className="axis-label">{labels[index]}</div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function App() {
  const [page, setPage] = useState(currentPage)
  const [health, setHealth] = useState<'Checking API' | 'API online' | 'API unavailable'>('Checking API')

  useEffect(() => {
    const navigate = () => setPage(currentPage())
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    checkHealth(controller.signal).then(
      () => setHealth('API online'),
      () => { if (!controller.signal.aborted) setHealth('API unavailable') },
    )
    return () => controller.abort()
  }, [])

  const panel = panels[page]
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
        <header>
          <div>
            <h1>{pages.find(([id]) => id === page)?.[1]}</h1>
            <p>{panel.description}</p>
          </div>
          {page !== 'models' && <span className="demo">Demo data</span>}
        </header>
        {panel.metrics.length > 0 && (
          <dl className="metrics">{panel.metrics.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}</dl>
        )}
        {panel.empty && <p className="panel empty">{panel.empty}</p>}
        {panel.chart && <WeeklyChart {...panel.chart} />}
        {panel.table && (
          <section className="panel">
            <h2>{panel.table.title}</h2>
            <div className="table-wrap">
              <table aria-label={panel.table.title}>
                <thead><tr>{panel.table.headers.map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
                <tbody>{panel.table.rows.map(([product, units, point, status]) => (
                  <tr key={product}>
                    <th scope="row">{product}</th><td>{units}</td><td>{point}</td>
                    <td><span className="stock-status" data-status={status}>{status}</span></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
