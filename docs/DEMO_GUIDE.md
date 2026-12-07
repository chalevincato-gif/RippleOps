# Demo guide

## Start with prepared SQLite data

From the repository root, with [local dependencies](../README.md#local-development-with-prepared-demo-data) installed, run the API and frontend in separate terminals.

```powershell
.venv/Scripts/python.exe backend/run_local_demo.py
npm.cmd --prefix frontend run dev
```

Open http://localhost:5173. The launcher first looks for `data/forecast/demo.sqlite`. It can also open an existing release-verification database when there is exactly one `data/forecast/release-runtime-*.sqlite` file. The prepared workstation snapshot is `data/forecast/release-runtime-825ca746082a437b818676cb1fd44db9.sqlite`, at migration revision `0003`. The earlier `data/forecast-verification.sqlite` contains data but has no Alembic revision record.

Pass `--database PATH` to select a prepared, migrated snapshot explicitly. Add `--check` to verify migrations and saved analytics and forecasts without starting the server. The launcher sets the database URL and demo mode within its own process. It opens the database read-only and serves saved model results directly from it.

If port 8000 is occupied, start the API with `--port 8001`. In the frontend terminal, run `$env:RIPPLEOPS_API_PROXY_TARGET = 'http://127.0.0.1:8001'` before starting Vite. Check http://127.0.0.1:8001/api/ready for schema readiness.

## Prepare data once when no snapshot is available

Use an existing trusted, migrated SQLite backup when available. The SQLite file, model artifacts and workbook are local data excluded from Git. A fresh workspace can instead provision a demo using [PostgreSQL through Docker](../README.md#docker). To prepare SQLite locally, install `backend/requirements-forecast.txt` and run these commands once, using the local workbook if it already exists.

```powershell
$env:PYTHONPATH = 'backend'
$env:RIPPLEOPS_DATABASE_URL = 'sqlite:///data/forecast/demo.sqlite'
New-Item -ItemType Directory -Force data/forecast | Out-Null
.venv/Scripts/python.exe -m alembic upgrade head
if (!(Test-Path -LiteralPath 'data/raw/online_retail_II.xlsx')) {
    .venv/Scripts/python.exe -m rippleops.cli download
}
.venv/Scripts/python.exe -m rippleops.cli import
.venv/Scripts/python.exe -m rippleops.train_forecast --limit 100
.venv/Scripts/python.exe backend/run_local_demo.py --check
```

Keep the prepared file and artifacts for later runs. For Docker, retain the prepared volumes, start with `docker compose up -d`, and open http://localhost:8080. Saved forecasts are served directly from the database in both workflows. Serialized models are used by the protected regeneration operation in development mode.

## Walkthrough and screenshot capture

1. Open Overview at `/#overview` and show historical totals and the monthly trend.
2. Open Sales analytics at `/#sales` and switch between daily and monthly aggregation.
3. Open Demand forecasting at `/#forecast`. Choose a product and show the historical demand, held-out forecasts and future prediction bands.
4. Open Model evaluation at `/#models`. Show revenue coverage, daily and weekly WAPE, and the daily model winner.
5. Open Inventory analysis at `/#inventory`. Change assumed stock or lead time and show the resulting budget impact and simulated stockout or excess-stock scenarios.

For portfolio screenshots, use a prepared demo on a 1440 × 900 viewport, wait for each page to finish loading, and use your browser's screenshot feature or OS capture tool. Capture the charts and labels together. Use synthetic scenario inputs and keep tokens, system paths, and database settings out of frame. Store shareable screenshots separately or add optimized images under docs only when they have been captured.
