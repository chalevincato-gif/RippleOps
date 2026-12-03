# Architecture

The Vite dashboard calls FastAPI through `/api`. FastAPI validates requests and delegates database work to SQLAlchemy query and persistence modules. PostgreSQL stores the normalized workbook rows and product-by-day totals. SQLite is used for isolated tests. The app opens connections lazily, and the liveness endpoint can run before a database is configured.

Forecasting reads the existing product-day totals. The API starts a background worker, and the CLI can run the same benchmark directly. PostgreSQL retains training and prediction history. Local MLflow tracks experiments and the filesystem stores the serialized winner. [Forecasting workflow](MODEL_METHODOLOGY.md)

## Import path

The CLI downloads the official workbook and preserves it on disk. The reader streams the two sheets in chronological sheet order and sends bounded batches to the persistence module. A database transaction claims the source, writes the rows, builds the daily totals and commits the quality report. The SHA-256 identifies a repeat import. The source claim serializes concurrent attempts, and PostgreSQL readers see a consistent snapshot. A failed transaction rolls back all analytical changes and records a failed run when the database is available. Migrations advance the existing baseline in place.

## API

| Method and path | Result |
| --- | --- |
| GET /api/data/status | Source attribution, workbook availability, and latest and completed import metadata |
| GET /api/data/quality | Quality report for the completed import, or null fields before import |
| POST /api/data/import | Imports the fixed local workbook. Omit the body or send an empty object. Returns 201 for a new import or 200 for a repeat. |
| GET /api/analytics/overview | Revenue, units, invoice line count, distinct orders, and product count |
| GET /api/analytics/sales | Daily or monthly series, optionally scoped by stock code |
| GET /api/analytics/products | Paginated product rankings, sales velocity, unit distribution, and revenue concentration |
| GET /api/analytics/returns | Returned units and value, return and cancellation counts, and period breakdown |

Analytics use inclusive ISO dates `start_date` and `end_date`. The sales and returns endpoints accept `granularity=daily|monthly`. Product rankings accept `sort=units|revenue`, `limit`, and `offset`. Currency amounts use decimal strings in JSON. The responses contain aggregate results and omit customer identifiers.

Invalid filters and malformed workbooks return 422, a missing workbook returns 404, an attempt to replace the successfully imported source returns 409, and database availability problems return 503. Keep the administrative import endpoint on the trusted application network. Use the CLI for the initial workbook import to avoid HTTP timeout limits.

## Forecasting

The forecast routes use the import's daily gross-unit aggregates. Training runs in a single background worker per API process, and the same training pipeline is available through the CLI. Migration 0003 adds forecast run metadata, metric reports and per-product prediction snapshots. Local artifacts and MLflow tracking live under the Git-ignored forecast directory. Dashboard prediction reads use persisted snapshots, while the prediction POST reloads the selected model.

See the [model methodology](MODEL_METHODOLOGY.md) for the API contract and [forecast evaluation](FORECAST_EVALUATION.md) for experiment interpretation.

## Operational diagnostics

Forecast run reports persist the expanded score breakdowns, segment profiles, matched policy evaluation and interval diagnostics in the existing metrics JSON. Product snapshots retain the default policy forecast and per-model alternatives. The model artifact contains the fitted candidates for repeat inference, and prior single-model artifacts remain readable. The expanded APIs reuse the existing run identifier and tables.

The inventory planner reads an available forecast snapshot and accepts synthetic assumptions per request. Recommendations and scenarios run synchronously in an independent calculation module. The UI retains the existing historical inventory analytics and adds the simulator alongside it. [Inventory decision methodology](INVENTORY_DECISION_METHODOLOGY.md)

## Platform performance verification

Five warm in-process FastAPI requests were timed per endpoint on the full imported SQLite verification database on the Windows development machine. The measurements include SQL and response serialization. They exclude network transport, browser rendering, gzip and PostgreSQL. The verification used the same workbook and persisted 500-product forecast run throughout.

| Endpoint | Before median | After median | Uncompressed JSON before → after |
| --- | ---: | ---: | ---: |
| Forecast run 2 evaluation summary | 115.61 ms | 67.25 ms | 1,970,397 → 22,428 bytes |
| Monthly sales totals | 1,834.14 ms | 1,041.94 ms | 4,423 → 4,423 bytes |

The dashboard requests `include_products=false` on the metrics endpoint and fetches only the selected product's diagnostics. The default metrics response remains available for full analysis. Monthly SQL groups by one bucket, using a month prefix in SQLite and date truncation in PostgreSQL. Sales and returns use the same grouping. For context, unmodified baseline endpoints measured 859.15 ms for overview, 523.85 ms for a 20-product page, and 13.63 ms for forecast results. These single-machine timings do not establish a PostgreSQL latency target. The daily overview still scans transaction-level data to count distinct orders, which can be profiled with PostgreSQL EXPLAIN when a live environment is available.
