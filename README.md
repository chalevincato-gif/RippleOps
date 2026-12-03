# RippleOps

RippleOps is a retail analytics and ML engineering portfolio project. It turns the public UCI Online Retail II workbook into a sales dashboard, a reproducible forecasting benchmark, and an interactive replenishment simulator.

- Explore historical sales, returns, and product demand across 1,067,371 imported transactions.
- Compare 11 candidate forecasts by product, horizon, segment, and evaluation window. Inspect actuals, forecasts, and prediction intervals separately.
- Simulate lead-time demand, safety stock, purchasing constraints, and stockout or excess-stock scenarios.

## Screenshots

The local read-only demo uses historical UCI sales and saved benchmark forecasts.

![RippleOps Overview showing historical sales totals, monthly trend, and top products](docs/screenshots/overview.webp)

[Demand forecast and prediction intervals](docs/screenshots/forecast.webp) ? [Model evaluation](docs/screenshots/evaluation.webp) ? [Synthetic inventory simulation](docs/screenshots/inventory.webp)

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

### Local development

Use Python 3.12, Node.js 24 and an existing PostgreSQL instance. Configure `RIPPLEOPS_DATABASE_URL` in the ignored `.env` and use the repository root.

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -m pip install -r backend/requirements-forecast.txt
npm.cmd --prefix frontend ci
.venv/Scripts/python.exe -m alembic upgrade head
$env:PYTHONPATH = 'backend'
.venv/Scripts/python.exe -m rippleops.cli download
.venv/Scripts/python.exe -m rippleops.cli import
.venv/Scripts/python.exe -m rippleops.train_forecast --limit 100
.venv/Scripts/python.exe -m uvicorn rippleops.main:app --app-dir backend --reload
```

Run `npm.cmd --prefix frontend run dev` in a second terminal and open http://localhost:5173. Local FastAPI exposes OpenAPI at http://localhost:8000/docs. [Development and checks](docs/DEVELOPMENT.md) · [Security and modes](docs/SECURITY.md) · [CI/CD](docs/CI_CD.md)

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
