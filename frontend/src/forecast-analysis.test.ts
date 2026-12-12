import { expect, it } from 'vitest'
import { compareSavedForecasts, summarizeForecast, weeklyForecastPeriods, type ForecastPoint } from './forecast-analysis'

function point(date: string, y: number | null, predicted: number | null = null): ForecastPoint {
  return { date, y, predicted }
}

it('groups history and predictions around the forecast start without combining daily interval bounds', () => {
  const start = '2011-12-10'
  const history = [
    point('2011-12-02', 1),
    point('2011-12-03', 0),
    point('2011-12-09', 12),
  ]
  const future = [
    { ...point(start, null, 10), lower: 7, upper: 15 },
    { ...point('2011-12-16', null, 11), lower: 8, upper: 16 },
    point('2011-12-17', null, 9),
  ]

  expect(weeklyForecastPeriods(history, start)).toEqual([
    { date: '2011-12-02', endDate: '2011-12-02', dayCount: 1, y: 1, predicted: null },
    { date: '2011-12-03', endDate: '2011-12-09', dayCount: 2, y: 12, predicted: null },
  ])
  expect(weeklyForecastPeriods(future)).toEqual([
    { date: start, endDate: '2011-12-16', dayCount: 2, y: null, predicted: 21 },
    { date: '2011-12-17', endDate: '2011-12-17', dayCount: 1, y: null, predicted: 9 },
  ])
})

it('preserves zero and peak observations and counts only available forecast values', () => {
  const peak = point('2011-12-09', 120)
  expect(summarizeForecast([
    point('2011-12-07', 0), point('2011-12-08', null), peak,
  ], [
    point('2011-12-10', null, 0), point('2011-12-11', null), point('2011-12-12', null, 2.5),
  ])).toEqual({ peak, observedDays: 2, zeroDays: 1, units: 2.5, forecastDays: 2 })
})

it('compares forecast and backtest calculations on matched dates with available data', () => {
  const primary = {
    future: [point('2011-12-10', null, 3), point('2011-12-11', null, 9)],
    validation: [
      point('2011-12-01', 7, 4), point('2011-12-02', 3, 5),
      point('2011-12-03', 12, 6), point('2011-12-04', 2, 6),
    ],
  }
  const comparison = {
    future: [point('2011-12-10', null, 7), point('2011-12-11', null), point('2011-12-12', null, 5)],
    validation: [point('2011-12-01', 7, 7), point('2011-12-02', 3, 2), point('2011-12-04', 1, 6)],
  }
  expect(compareSavedForecasts(primary, comparison)).toEqual({
    forecastDays: 1, primaryUnits: 3, comparisonUnits: 7, scoredDays: 2, primaryWape: 0.5, comparisonWape: 0.1,
  })
  const zeroTotal = { future: [], validation: [point('2011-12-05', 0, 4)] }
  expect(compareSavedForecasts(zeroTotal, zeroTotal)).toMatchObject({
    scoredDays: 1, primaryWape: null, comparisonWape: null,
  })
})
