export const pages = [
  ['overview', 'Overview'],
  ['sales', 'Sales analytics'],
  ['forecast', 'Demand forecasting'],
  ['inventory', 'Inventory analysis'],
  ['models', 'Model evaluation'],
] as const

export type Page = (typeof pages)[number][0]

interface Panel {
  description: string
  metrics: [string, string][]
  chart?: { title: string; labels: string[]; values: number[] }
  table?: { title: string; headers: string[]; rows: string[][] }
  empty?: string
}

const weekly = { title: 'Weekly units sold', labels: ['Nov 2', 'Nov 9', 'Nov 16', 'Nov 23'], values: [284, 329, 301, 370] }
const stock = {
  title: 'Stock watchlist',
  headers: ['Product', 'Units on hand', 'Reorder point', 'Status'],
  rows: [
    ['House blend coffee', '24', '30', 'Reorder'],
    ['Oat milk', '38', '36', 'Watch'],
    ['Paper filters', '95', '40', 'Healthy'],
  ],
}

export const panels: Record<Page, Panel> = {
  overview: {
    description: 'Track demand, sales activity, and inventory in one place.',
    metrics: [['Units sold', '1,284'], ['Average weekly units', '321'], ['Items below reorder point', '1']],
    chart: weekly,
    table: stock,
  },
  sales: {
    description: 'Review weekly sales volume across the sample business.',
    metrics: [['Units sold', '1,284'], ['Peak week', '370 units']],
    chart: weekly,
  },
  forecast: {
    description: 'Review the demand forecast once a model has been trained.',
    metrics: [['Historical weeks', '4']],
    chart: weekly,
    empty: 'No forecast is available yet. The chart shows historical demo sales.',
  },
  inventory: {
    description: 'Review on-hand inventory against sample reorder points.',
    metrics: [['Products tracked', '3'], ['Items below reorder point', '1']],
    table: stock,
  },
  models: {
    description: 'Compare a baseline and an ML forecast on held-out time periods.',
    metrics: [],
    empty: 'No evaluation runs yet. Metrics will appear after models are evaluated.',
  },
}
