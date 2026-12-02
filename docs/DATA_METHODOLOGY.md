# Data methodology

Daqing Chen, *Online Retail II*, UCI Machine Learning Repository, 2012. The dataset is available under Creative Commons Attribution 4.0 International. RippleOps normalizes the source and derives sales and demand summaries. [UCI dataset and download](https://archive.ics.uci.edu/dataset/502/online+retail+ii) · [DOI](https://doi.org/10.24432/C5CG6D) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Normalization and quality

- Read both workbook sheets into one timeline. Retain sheet name and physical Excel row number alongside normalized values. Keep the original file for examining exact source values.
- Trim and normalize identifiers. Missing stock codes make the row invalid. Descriptions can be null and the dashboard can display the stock code when no name is available.
- Parse dates consistently as the workbook's local wall-clock values. Require a nonblank invoice identifier, a nonzero signed integer quantity, and a nonnegative decimal price with up to four fractional digits. Zero price is flagged and eligible when the other fields qualify.
- Flag exact duplicate source records across both sheets and use the first occurrence for aggregation. Preserve all copies and quality flags.
- A valid positive quantity is a sale unless the invoice is marked cancelled. A valid negative quantity represents a return. On a cancelled invoice, a valid negative line also contributes to returns. Positive cancellation lines contribute only to cancellation counts. Invalid rows remain in storage and are excluded from analytics.
- Quality reports show worksheet totals, mutually exclusive row classifications, duplicates, missing fields, issues and eligible lines. Issue counts may overlap.

## Metric definitions

| Metric | Computation |
| --- | --- |
| Gross units and gross or total revenue | Sum eligible positive units and quantity times unit price. |
| Returned units and value | Sum absolute eligible negative quantities and their values, including negative cancellation lines. |
| Net units and revenue | Subtract the respective returned totals from gross totals. |
| Transactions and orders | Sale line count and distinct invoice numbers across eligible sales, respectively. |
| Unique products | Distinct product codes with qualifying activity in the selected date range. |
| Daily and monthly trends | Aggregate product-day totals by calendar date and month. Monthly labels are the first of the month. Inactive periods are omitted. |
| Top sellers and highest revenue | Rank products by gross units or gross revenue, using product code to break ties. |
| Sales velocity | Divide gross sold units by the inclusive number of calendar days in the requested window bounded by the dataset's qualifying date range. |
| Product distribution | Count products in the 0, 1–99, 100–999, and 1,000+ gross unit buckets. |
| Revenue concentration | Divide the top 10 products' gross revenue by all gross revenue in the range. A product's share uses the same denominator. |

Returns are assigned to the date on their own invoice. A return and its original sale may fall in different periods. Product velocity and history describe observed demand. Inventory quantities require an independent inventory source.
