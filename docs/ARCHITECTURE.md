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
