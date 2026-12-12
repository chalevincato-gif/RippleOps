export type ForecastPoint = {
  date: string
  y: number | null
  predicted: number | null
  lower?: number | null
  upper?: number | null
}

export type ForecastPeriod = ForecastPoint & { endDate?: string; dayCount?: number }

const dayMs = 86_400_000

function utcDay(date: string) {
  return Date.parse(date + 'T00:00:00Z') / dayMs
}

function periodTotal(points: ForecastPoint[], field: 'y' | 'predicted') {
  let total = 0
  for (const point of points) {
    const value = point[field]
    if (value == null) return null
    total += value
  }
  return total
}

export function weeklyForecastPeriods(
  points: ForecastPoint[], anchorDate = points[0]?.date,
): ForecastPeriod[] {
  if (!anchorDate) return []
  const anchor = utcDay(anchorDate)
  const buckets = new Map<number, ForecastPoint[]>()
  for (const point of points) {
    const week = Math.floor((utcDay(point.date) - anchor) / 7)
    const days = buckets.get(week)
    if (days) days.push(point)
    else buckets.set(week, [point])
  }

  return [...buckets.values()].map(days => ({
    date: days[0].date,
    endDate: days[days.length - 1].date,
    dayCount: days.length,
    y: periodTotal(days, 'y'),
    predicted: periodTotal(days, 'predicted'),
  }))
}

export function summarizeForecast(history: ForecastPoint[], future: ForecastPoint[]) {
  let peak: ForecastPoint | undefined
  let observedDays = 0
  let zeroDays = 0
  for (const point of history) {
    if (point.y == null) continue
    observedDays++
    if (point.y === 0) zeroDays++
    if (!peak || point.y > (peak.y ?? 0)) peak = point
  }

  let units = 0
  let forecastDays = 0
  for (const point of future) {
    if (point.predicted == null) continue
    units += point.predicted
    forecastDays++
  }
  return { peak, observedDays, zeroDays, units, forecastDays }
}

type ComparableSeries = { future: ForecastPoint[]; validation: ForecastPoint[] }

export function compareSavedForecasts(primary: ComparableSeries, comparison: ComparableSeries) {
  const comparisonFuture = new Map(comparison.future.map(point => [point.date, point.predicted]))
  let forecastDays = 0
  let primaryUnits = 0
  let comparisonUnits = 0
  for (const point of primary.future) {
    const other = comparisonFuture.get(point.date)
    if (point.predicted == null || other == null) continue
    forecastDays++
    primaryUnits += point.predicted
    comparisonUnits += other
  }

  const comparisonValidation = new Map(comparison.validation.map(point => [point.date, point]))
  let scoredDays = 0
  let actualUnits = 0
  let primaryError = 0
  let comparisonError = 0
  for (const point of primary.validation) {
    const other = comparisonValidation.get(point.date)
    if (point.y == null || point.predicted == null || other?.predicted == null || other.y !== point.y) continue
    scoredDays++
    actualUnits += point.y
    primaryError += Math.abs(point.predicted - point.y)
    comparisonError += Math.abs(other.predicted - point.y)
  }
  return {
    forecastDays, primaryUnits, comparisonUnits, scoredDays,
    primaryWape: actualUnits > 0 ? primaryError / actualUnits : null,
    comparisonWape: actualUnits > 0 ? comparisonError / actualUnits : null,
  }
}
