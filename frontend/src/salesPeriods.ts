import type { SalesPoint } from './api'

export const dayMilliseconds = 86_400_000
const mondayEpoch = 4 * dayMilliseconds
const weekMilliseconds = 7 * dayMilliseconds

export function salesWeekIndex(period: string) {
  return Math.floor((Date.parse(period) - mondayEpoch) / weekMilliseconds)
}

export function salesWeekStart(index: number) {
  return new Date(index * weekMilliseconds + mondayEpoch)
}

// Amounts originate from the workbook's four-decimal unit prices. Sum in fixed-point units.
export const salesAmountScale = 10_000
export const fixedMoney = (amount: string) => Math.round(Number(amount) * salesAmountScale)

export function aggregateSalesWeeks(days: SalesPoint[]): SalesPoint[] {
  const weeks = new Map<number, {
    grossRevenue: number; returnedValue: number; netRevenue: number;
    grossUnits: number; returnedUnits: number; netUnits: number;
  }>()
  for (const day of days) {
    const week = salesWeekIndex(day.period)
    const totals = weeks.get(week) ?? {
      grossRevenue: 0, returnedValue: 0, netRevenue: 0, grossUnits: 0, returnedUnits: 0, netUnits: 0,
    }
    totals.grossRevenue += fixedMoney(day.gross_revenue)
    totals.returnedValue += fixedMoney(day.returned_value)
    totals.netRevenue += fixedMoney(day.net_revenue)
    totals.grossUnits += day.gross_units
    totals.returnedUnits += day.returned_units
    totals.netUnits += day.net_units
    weeks.set(week, totals)
  }
  const amount = (value: number) => (value / salesAmountScale).toFixed(4)
  return [...weeks].map(([week, totals]) => ({
    period: salesWeekStart(week).toISOString().slice(0, 10),
    gross_revenue: amount(totals.grossRevenue), returned_value: amount(totals.returnedValue),
    net_revenue: amount(totals.netRevenue), gross_units: totals.grossUnits,
    returned_units: totals.returnedUnits, net_units: totals.netUnits,
  }))
}
