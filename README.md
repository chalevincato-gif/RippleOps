# RippleOps

Operational analytics for small businesses. The bootstrap dashboard includes overview, sales, demand forecasting, inventory, and model evaluation pages. Sample sales and inventory are labelled demo data. Training and evaluation are pending.

## Local setup

From the repository root in PowerShell:

```powershell
python -m venv .venv
& '.\.venv\Scripts\python.exe' -m pip config --site set global.cache-dir 'D:\DevCache\pip'
& '.\.venv\Scripts\python.exe' -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci --cache 'D:\DevCache\npm'
```

Start the backend from the repository root:

```powershell
& '.\.venv\Scripts\python.exe' -m uvicorn rippleops.main:app --app-dir backend --reload
```

Start the frontend from the repository root in another terminal:

```powershell
npm.cmd --prefix frontend run dev
```

Open http://localhost:5173. Vite proxies `/api` to FastAPI on port 8000. The API's liveness endpoint is `GET /api/health`. A production host should forward `/api` to FastAPI.

## Database

Copy `.env.example` to `.env` and set `RIPPLEOPS_DATABASE_URL` to the URL for an existing dedicated RippleOps database and role. Run these commands from the repository root:

```powershell
& '.\.venv\Scripts\python.exe' -m alembic upgrade head
```

The baseline establishes Alembic history. The API and demo dashboard can run without database credentials. SQLAlchemy opens its pool lazily when database access is requested.

## Checks

```powershell
& '.\.venv\Scripts\python.exe' -m pytest
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
```
