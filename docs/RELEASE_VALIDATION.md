# Release validation — 12 December 2026

This is a local portfolio readiness review, not a production deployment certification.

| Check | Observed result |
| --- | --- |
| Backend pytest | 56 passed; 8 warnings |
| Frontend Vitest | 19 passed in 4 files |
| TypeScript and production build | Passed via npm.cmd run build |
| Playwright | 51 cases reached passing status across 1440, 1024 and 390 pixel viewports; mocked API, not live Compose |
| Prepared SQLite demo | Launcher --check passed: demo_ready true, forecast run 3, AutoETS |
| Python dependency consistency | pip check passed |
| Frontend dependency audit | Zero reported vulnerabilities |
| Python advisory audit | Exit 1: 12 advisory rows for pip 25.0.1 only; latest listed fix 26.2.0 |
| Git credential signature scan | No matches in current tracked files and 7 reachable revisions; limited signature coverage |
| Fresh tracked-source SQLite | Migrations and alembic check passed using existing environment |
| Fresh dependency installation | Fresh archive and venv created; installation stopped after prolonged dependency resolution; incomplete |
| Docker / PostgreSQL | Blocked: desktop-linux daemon named pipe missing; no builds, live migration or persistence result |

Existing tests exercise import idempotency, temporal fitting, model roundtrip and demo restrictions. The full external workbook download, import and 100/500-product retraining were not repeated during this review. Historical benchmark numbers in the methodology documents are retained measurements, not new results from this validation.

Python requirements are not fully locked. Container OS packages, production load, backup restoration, HTTPS ingress and live PostgreSQL integration require further verification. The historical dataset ends on 9 December 2011; stock and supplier inputs are synthetic. AutoETS winning the daily benchmark does not imply low absolute error or commercial savings.

Start the prepared local demo in separate terminals from the repository root:

```powershell
.venv/Scripts/python.exe backend/run_local_demo.py --check
.venv/Scripts/python.exe backend/run_local_demo.py
```

```powershell
npm.cmd --prefix frontend run dev
```

Open http://localhost:5173. Fresh clones must first follow the one-time preparation in [Demo guide](DEMO_GUIDE.md). No administrative token is needed for subsequent read-only startup.
