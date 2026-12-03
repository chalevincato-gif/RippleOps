# RippleOps

Operational analytics and demand forecasting for small businesses. The dashboard reports sales and forecasts from UCI Online Retail II. Stock levels require a separate inventory source.

## Local setup

From the repository root in PowerShell:

```powershell
python -m venv .venv
& '.\.venv\Scripts\python.exe' -m pip config --site set global.cache-dir 'D:\DevCache\pip'
& '.\.venv\Scripts\python.exe' -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci --cache 'D:\DevCache\npm'
```

Use an existing PostgreSQL database and role dedicated to RippleOps. Copy `.env.example` to `.env` and set `RIPPLEOPS_DATABASE_URL` using the `postgresql+psycopg` driver. From the repository root, apply migrations, download the workbook, and import it:

```powershell
& '.\.venv\Scripts\python.exe' -m alembic upgrade head
$env:PYTHONPATH = 'backend'
& '.\.venv\Scripts\python.exe' -m rippleops.cli download
& '.\.venv\Scripts\python.exe' -m rippleops.cli import
```

The download preserves the Excel workbook under the Git-ignored `data/raw/` directory. The import reads both worksheets and can take several minutes. Run it again to retrieve the same completed run. For a local administrative session, `POST /api/data/import` also imports the workbook already on disk.

Start the backend from the repository root:

```powershell
& '.\.venv\Scripts\python.exe' -m uvicorn rippleops.main:app --app-dir backend --reload
```

Start the frontend from the repository root in another terminal:

```powershell
npm.cmd --prefix frontend run dev
```

Open http://localhost:5173. Vite proxies `/api` to FastAPI on port 8000. The API's liveness endpoint is `GET /api/health`. A production host should forward `/api` to FastAPI.

The [OpenAPI explorer](http://localhost:8000/docs) lists request parameters and response schemas. See the [architecture](docs/ARCHITECTURE.md), [data dictionary](docs/DATA_DICTIONARY.md), and [data methodology](docs/DATA_METHODOLOGY.md) for operational details.

## Checks

Install `backend/requirements-forecast.txt` in the existing virtual environment to run the full backend suite.

```powershell
& '.\.venv\Scripts\python.exe' -m pytest
npm.cmd --prefix frontend test
npm.cmd --prefix frontend exec -- tsc --noEmit -p frontend/tsconfig.json
npm.cmd --prefix frontend run build
```

## Demand forecasting

With PostgreSQL configured and the workbook imported, install the forecasting dependencies and train from the repository root.

```powershell
& '.\.venv\Scripts\python.exe' -m pip install -r backend/requirements-forecast.txt
& '.\.venv\Scripts\python.exe' -m alembic upgrade head
$env:PYTHONPATH = 'backend'
& '.\.venv\Scripts\python.exe' -m rippleops.train_forecast --limit 100 --windows 3
```

The dashboard's Model evaluation page can also start a training job. Review the resulting comparison and selected model, then choose a product on the Demand forecasting page. [Model methodology and API](docs/MODEL_METHODOLOGY.md) and [forecast evaluation](docs/FORECAST_EVALUATION.md)
