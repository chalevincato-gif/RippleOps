# Data dictionary

| Workbook column | Normalized meaning |
| --- | --- |
| Invoice | Invoice identifier. A leading C denotes cancellation. |
| StockCode | Product code. Text retains alphanumeric codes. |
| Description | Product description from the workbook. May be missing. |
| Quantity | Signed integer units on the invoice line. |
| InvoiceDate | Invoice time as recorded in the workbook. Reports use its calendar date. |
| Price | Unit price in GBP. |
| Customer ID | Source customer identifier. Used in source-row comparison and missing-value counts and omitted from normalized storage and API responses. |
| Country | Source customer country. Used in source-row comparison and missing-value counts. |

| Table | Grain and keys | Data |
| --- | --- | --- |
| `import_runs` | One attempt per primary key `id`. A partial unique index protects the active or completed source. | Source URL, workbook hash, status, start and finish times, quality counts and error summary. |
| `products` | One catalog row per primary key `stock_code`. | First available description in workbook order. |
| `sales_transactions` | One preserved workbook line per primary key `id`. Unique import run, sheet and row number. Foreign keys reference the run and product. | Invoice, source row, stock code, description, date, signed units, decimal unit price, classification, duplicate flag and issue codes. Indexed by date and invoice and by product and date. |
| `daily_product_sales` | One product and calendar day per composite primary key. Product foreign key references the catalog. Indexed by day. | Gross and returned units, gross and returned value, sale and return line counts, and cancellation line count. |
