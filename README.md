# RippleOps

RippleOps is a retail analytics and ML engineering portfolio project. It turns the public UCI Online Retail II workbook into a sales dashboard, a reproducible forecasting benchmark, and an interactive replenishment simulator.

- Explore historical sales, returns, and product demand across 1,067,371 imported transactions.
- Compare 11 candidate forecasts by product, horizon, segment, and evaluation window. Inspect actuals, forecasts, and prediction intervals separately.
- Simulate lead-time demand, safety stock, purchasing constraints, and stockout or excess-stock scenarios.

## Screenshots

The local read-only demo uses historical UCI sales and saved benchmark forecasts.

![RippleOps Overview showing historical sales totals, monthly trend, and top products](docs/screenshots/overview.webp)

[Sales analytics](docs/screenshots/sales.webp) | [Demand forecast and prediction intervals](docs/screenshots/forecast.webp) ? [Model evaluation](docs/screenshots/evaluation.webp) ? [Synthetic inventory simulation](docs/screenshots/inventory.webp)

## Architecture

```mermaid
flowchart LR
  U[UCI Online Retail II] --> I[Download and import CLI]
  I --> P[(PostgreSQL)]
  P --> T[Temporal evaluation and training CLI]
  T --> M[Local MLflow and model artifacts]
  T --> P
  P --> A[FastAPI]
  M --> A
  A --> R[React dashboard]
```

React, TypeScript and Vite power the dashboard. FastAPI, Python 3.12, SQLAlchemy and Alembic serve and persist results in PostgreSQL 18. StatsForecast, MLForecast, LightGBM, pandas and NumPy implement the forecasting pipeline. MLflow tracks local experiments. [Architecture and API map](docs/ARCHITECTURE.md)

## Run RippleOps

### Docker

Copy `.env.example` to `.env` and set a unique URL-safe hex value for `POSTGRES_PASSWORD`. Run these once to seed a fresh demo.

```powershell
docker compose up -d db
docker compose run --rm migrate
docker compose run --rm api python -m rippleops.cli download
docker compose run --rm api python -m rippleops.cli import
docker compose run --rm api python -m rippleops.train_forecast --limit 100
docker compose run --rm api python -m rippleops.cli demo-check
```

For ordinary startup, run `docker compose up -d` and open http://localhost:8080. The dashboard defaults to read-only demo mode. Persistent volumes retain the database, workbook and local forecast artifacts. Ordinary startup uses the prepared volumes. [Deployment and storage](docs/DEPLOYMENT.md) · [Demo guide](docs/DEMO_GUIDE.md)

### Local development with prepared demo data

Use Python 3.12 and Node.js 24. Install dependencies once from the repository root.

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
```

For the validated Windows Python 3.12 serving/test versions, replace `backend/requirements.txt` with `backend/requirements-lock.txt`. The lock pins the existing tested environment without upgrading it. It excludes the optional forecasting stack and does not establish a Linux dependency lock. One-time model training still requires `backend/requirements-forecast.txt`; those transitive dependencies remain unlocked. `npm ci` uses the committed frontend lockfile.

Start the API with `.venv/Scripts/python.exe backend/run_local_demo.py`. It opens the existing prepared SQLite data in read-only mode and checks the migrations and saved forecasts before serving. In a second terminal, run `npm.cmd --prefix frontend run dev` and open http://localhost:5173. Local FastAPI exposes OpenAPI at http://127.0.0.1:8000/docs.

Use the [demo guide](docs/DEMO_GUIDE.md) to select a saved database or prepare one for a fresh workspace. For PostgreSQL development, protected operations, and test commands, see [Development](docs/DEVELOPMENT.md), [Security](docs/SECURITY.md), and [CI/CD](docs/CI_CD.md).

## ML lifecycle and benchmark

The importer validates and deduplicates source rows and materializes product-day aggregates. The trainer selects active products using only the initial training period. Each run compares three expanding training windows followed by 28-day holdouts. It persists global, segment, product, horizon and weekly scores and stores fitted models locally for forecast regeneration.

| Cohort | Earliest-cutoff revenue coverage | Best daily WAPE | Best seven-day WAPE |
| --- | ---: | ---: | ---: |
| 100 products | 20.00% | AutoETS 97.39% | TSB 58.02% |
| 500 products | 50.78% | AutoETS 103.21% | TSB 61.28% |

Daily values and seven-day sums evaluate different targets. The daily errors remain large. [Model methodology](docs/MODEL_METHODOLOGY.md) · [Measured results](docs/FORECAST_EVALUATION.md)

## Demo walkthrough and screenshots

Open Overview for the historical dataset, Demand forecasting to compare models and see future values, Model evaluation for held-out errors, and Inventory analysis to vary synthetic assumptions. [2?3 minute demo and screenshot checklist](docs/DEMO_SCRIPT.md) ? [Demo setup](docs/DEMO_GUIDE.md)

[Portfolio case study](docs/PORTFOLIO_CASE_STUDY.md) ? [Interview preparation](docs/INTERVIEW_PREPARATION.md) ? [Release notes](docs/RELEASE_NOTES.md)

## Dataset and limitations

Daqing Chen, *Online Retail II*, UCI Machine Learning Repository, 2012, licensed CC BY 4.0. The imported historical data spans December 2009 through **December 9, 2011**. The verification forecast extends to January 6, 2012. [UCI dataset and DOI](https://archive.ics.uci.edu/dataset/502/online+retail+ii) · [Data methodology](docs/DATA_METHODOLOGY.md)

Demand is inferred from recorded sales. Current stock, purchasing costs, supplier terms and lead times are synthetic inputs. Forecast uncertainty and simulations show trade-offs and provide no evidence of guaranteed commercial savings. The repository describes a portfolio system with reproducible local benchmarks.

## Fresh checkout prerequisites

A clone contains no prepared SQLite database, workbook or fitted models. The installation commands above install serving dependencies only. For a fresh local demo, additionally install `.venv/Scripts/python.exe -m pip install -r backend/requirements-forecast.txt`, then follow [one-time preparation](docs/DEMO_GUIDE.md#prepare-data-once-when-no-snapshot-is-available). Preparation migrates a new database, downloads and imports the workbook, and trains saved forecasts. Subsequent read-only startup uses the launcher and requires no administrative token. PostgreSQL development setup is documented separately in [Development](docs/DEVELOPMENT.md).
