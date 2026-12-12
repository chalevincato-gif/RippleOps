import { describe, expect, it } from 'vitest'
import type { SalesPoint } from './api'
import { aggregateSalesWeeks } from './salesPeriods'

describe('weekly sales aggregation', () => {
  it('sums the supplied days into Monday weeks across a year boundary, retaining negative net revenue', () => {
    const first: SalesPoint = {
      period: '2011-12-31', gross_revenue: '4.0001', returned_value: '3.0002', net_revenue: '0.9999',
      gross_units: 3, returned_units: 1, net_units: 2,
    }
    const second: SalesPoint = {
      period: '2012-01-01', gross_revenue: '0.0000', returned_value: '2.5003', net_revenue: '-2.5003',
      gross_units: 0, returned_units: 4, net_units: -4,
    }
    expect(aggregateSalesWeeks([first, second, { ...first, period: '2012-01-16' }])).toEqual([
      {
        period: '2011-12-26', gross_revenue: '4.0001', returned_value: '5.5005', net_revenue: '-1.5004',
        gross_units: 3, returned_units: 5, net_units: -2,
      },
      { ...first, period: '2012-01-16' },
    ])
  })
})
