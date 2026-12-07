# Development

Use Python 3.12 in the workspace `.venv` and Node.js 24 with the checked-in lockfile. For normal dashboard development against saved data, start the [prepared SQLite demo](DEMO_GUIDE.md). The smaller `backend/requirements.txt` environment serves saved forecasts. Install `backend/requirements-forecast.txt` when running model training or regeneration.

## PostgreSQL and administrative workflows

For direct Uvicorn development, provision PostgreSQL and set `RIPPLEOPS_DATABASE_URL` in the ignored repository-root `.env` based on `.env.example`. Ordinary Uvicorn uses that setting or a process environment override. With the URL unset, the process can serve `/api/health`, while `/api/ready` and data requests return HTTP 503. Use `/api/capabilities` to check the active mode and administrative access.

From the repository root, run these operations independently.

| Operation | Command |
| --- | --- |
| Migrate database | `.venv/Scripts/python.exe -m alembic upgrade head` |
| Download workbook | `.venv/Scripts/python.exe -m rippleops.cli download` |
| Import workbook | `.venv/Scripts/python.exe -m rippleops.cli import` |
| Train models | `.venv/Scripts/python.exe -m rippleops.train_forecast --limit 100 --windows 3` |
| Verify prepared demo | `.venv/Scripts/python.exe -m rippleops.cli demo-check` |
| Start API | `.venv/Scripts/python.exe -m uvicorn rippleops.main:app --app-dir backend --reload` |
| Start dashboard | `npm.cmd --prefix frontend run dev` |

Set `$env:PYTHONPATH = 'backend'` before the workbook and training commands. Ordinary API startup leaves imports and training to explicit administrative actions.

## Checks

Use `.venv/Scripts/python.exe -m pytest`, `npm.cmd --prefix frontend test`, `npm.cmd --prefix frontend exec -- tsc --noEmit -p frontend/tsconfig.json` and `npm.cmd --prefix frontend run build`. Run `.venv/Scripts/python.exe -m alembic check` against a migrated database. For benchmark repeatability, use the same workbook hash, dependency versions, cutoff settings and cohort size.
