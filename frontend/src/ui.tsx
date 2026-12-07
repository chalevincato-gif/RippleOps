import { useId, type ReactNode } from 'react'

const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  sales: 'M3 3v18h18 M7 16l4-5 4 2 5-7',
  forecast: 'M3 4v16h18 M7 14l4-4 3 2 M14 12l2-2 M18 8l2-2',
  inventory: 'M12 3l9 5-9 5-9-5z M3 8v8l9 5 9-5V8 M12 13v8',
  models: 'M9 3h6 M10 3v6l-6 10a1.3 1.3 0 001 2h14a1.3 1.3 0 001-2L14 9V3 M8 15h8',
  brand: 'M4 15c3 0 4.5-6 8-6s5 6 8 6 M4 19c3 0 4.5-5 8-5s5 5 8 5 M7 8c1.5-2 3-3 5-3s3.5 1 5 3',
  alert: 'M10.3 4.8a2 2 0 013.4 0l7.1 12.4a2 2 0 01-1.7 3H4.9a2 2 0 01-1.7-3z M12 9v4 M12 16h.01',
  empty: 'M4 5h16v14H4z M8 9h8 M8 13h5',
  chevron: 'M9 6l6 6-6 6',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
} as const

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}

export function Panel({ title, subtitle, action, className = '', children }: {
  title?: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string; children: ReactNode
}) {
  return <section className={`panel ${className}`}>
    {(title || subtitle || action) && <div className="panel-heading">
      <div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>
      {action}
    </div>}
    {children}
  </section>
}

export function LoadingState({ label }: { label: string }) {
  return <div className="panel state-loading" role="status">
    <span>{label}</span>
    <div aria-hidden="true" className="skeleton-lines"><i /><i /><i /></div>
  </div>
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return <div className="state-message">
    <span className="state-icon"><Icon name="empty" /></span>
    <div><strong>{title}</strong><p>{description}</p></div>
  </div>
}

export function ErrorState({ service, message, retry }: {
  service: string; message: string; retry?: () => void
}) {
  return <div className="state-message state-error" role="alert">
    <span className="state-icon"><Icon name="alert" /></span>
    <div><strong>{service}</strong><p>{message}</p></div>
    {retry && <button type="button" onClick={retry}>Retry</button>}
  </div>
}

export function InfoTip({ text }: { text: string }) {
  const id = useId()
  return <span className="info-tip">
    <button type="button" aria-label="Metric definition" aria-describedby={id}>?</button>
    <span id={id} role="tooltip">{text}</span>
  </span>
}

export function MetricCard({ label, value, description, note }: {
  label: string; value: ReactNode; description?: string; note?: ReactNode
}) {
  return <div className="metric-card">
    <dt>{label}{description && <InfoTip text={description} />}</dt>
    <dd>{value}</dd>
    {note && <dd className="metric-note">{note}</dd>}
  </div>
}

export function StatusBadge({ children, tone = 'neutral' }: {
  children: ReactNode; tone?: 'neutral' | 'success' | 'warning' | 'info'
}) {
  return <span className="status-badge" data-tone={tone}>{children}</span>
}
