# Release validation — 12 December 2026

This is a local portfolio readiness review, not a production deployment certification. The table below records the first validation session; the follow-up section records the subsequent Docker-enabled checks.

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

## Docker-enabled follow-up

Docker Desktop 4.82.0 and Engine 29.6.1 are available on Linux amd64. Docker's data disk is `D:\DockerData\DockerDesktopWSL\disk\docker_data.vhdx` (about 16.24 GB at preflight). Preflight free space was about 2.56 GB on C: and 56.5 GB on D:. Installation caches and isolated checkouts were kept under D:. Existing unrelated containers and volumes were preserved; no prune or volume deletion was performed.

The isolated Compose project is `rippleops-validation-20261212`, with separate project volumes, validation image tags, and intended frontend port 18080. Compose configuration validation passed. Both application image builds were attempted, but failed before application layers: first fetching `docker/dockerfile:1` returned EOF, then the Docker Hub token request to `auth.docker.io` timed out after IPv6 resolution. These are registry/network failures, not successful image builds. The PostgreSQL 18 image subsequently downloaded and its isolated container became healthy. Nginx proxying and full application-container startup remain unverified.

| Follow-up check | Actual result |
| --- | --- |
| Backend full suite | Exit 0; 56 passed, 8 warnings |
| Fresh Windows Python 3.12 serving/test installation | Exit 0 using `backend/requirements-lock.txt`; pip check passed |
| Fresh SQLite preparation | Alembic upgrade and schema check passed; 11 import/idempotence/readiness/demo-access tests passed in fresh environment |
| Fresh frontend npm ci | Exit 0; lock consistent; zero reported vulnerabilities |
| Fresh frontend unit tests | Exit 0; 19 tests in 4 files |
| Fresh TypeScript and production build | Exit 0 via npm run build |
| Initial Playwright run, three workers | Exit 1; 45 passed, 6 timeouts (including four context teardown timeouts) |
| Retry of six failed browser cases, one worker | Exit 0; 6 passed |
| Final full Playwright suite, one worker | Exit 0; 51 passed in 5.2 minutes; original HTML/list reporters shut down naturally |

Playwright now uses one worker on Windows and retains three elsewhere. Coverage, assertions and timeouts are unchanged. Elevated execution was used because sandbox process inspection and cleanup were restricted. Browser tests used mocked APIs; they do not certify live PostgreSQL or Nginx integration.

The new Python lock pins the tested Windows serving/test environment without upgrades. It does not lock Linux containers or the full ML dependency stack. Full-dataset download and training were not repeated; synthetic fixture checks are not new model benchmark evidence. Registry access, Linux/full-ML dependency locking, container OS audits, load testing, backup restoration and public HTTPS ingress remain release limitations.

### PostgreSQL results

PostgreSQL 18.7 passed health checks in the isolated project. Local Python connected through a temporary `127.0.0.1:15432` mapping; that mapping and the additional default network exist only in the validation override, not the normal Compose file. Alembic upgrade succeeded, current revision was `0003 (head)`, and schema check reported no new upgrade operations.

A tiny synthetic workbook was imported twice with idempotence verified. A saved synthetic 28-day forecast enabled nonempty API checks. Readiness, analytics overview, forecast list/product, inventory recommendation and scenarios returned 200. Demo training returned 403. The test used local FastAPI TestClient against real PostgreSQL; it did not test Nginx or HTTP container networking.

Restart persistence passed: two transaction rows remained before and after database restart. The same warmed SQLAlchemy engine/application pool recovered afterward; readiness and forecast retrieval returned 200. The restart check exited 0. The isolated database remains running with its separate retained volume; existing SQLite/demo data was not changed.

The release commit includes the pre-existing, validated frontend working snapshot and browser harness so a checkout contains the tested suite. Unrelated methodology edits and temporary `.release-validation/` databases, scripts, overrides and environments are excluded.

## Final registry diagnosis and release preparation

Starting Git state: main at `3821f64f91324dc407c7832d628295c063653a7f`. Existing edits in DATA_METHODOLOGY.md, DEVELOPMENT.md and MODEL_METHODOLOGY.md were inspected and preserved outside this follow-up commit. Temporary validation data remains untracked and excluded. Nothing was pushed or publicly deployed.

Engine 29.6.1 responds. Docker reports HTTP and HTTPS proxy `http.docker.internal:3128`, with `hubproxy.docker.internal` excluded. This is the Docker Desktop internal proxy; its presence alone does not establish a proxy defect. Cached images include PostgreSQL and unrelated existing applications, but not Python, Node, Nginx or the Dockerfile frontend required for application builds.

Host DNS returned auth.docker.io A=69.63.176.15 and registry-1.docker.io A=104.244.46.93. A query directed at 1.1.1.1 returned auth A=199.96.58.85 and the same registry answer. DNS answers alone do not prove interception or identify the responsible network component. Interfaces include SSTAP with loopback DNS and WiFi DNS servers; no settings were changed.

Both host HTTPS HEAD probes, to the registry v2 endpoint and the scoped authentication token endpoint, failed to connect within 10 seconds (curl exit 28). A control request to www.docker.com was reset (curl exit 35). Docker manifest inspection for python:3.12-slim-bookworm failed with a registry request timeout while awaiting headers (manifest exit 1). This reproduces the network-access blocker independently of the application build. TLS verification remained enabled. No credentials, proxy settings or Docker global settings were changed.

Application builds were not repeated after these registry probes failed. No application images, image sizes, runtime image configuration or image filesystem secret scan can be certified. Static review confirms the Docker build-context allowlist excludes .env and local data. The existing isolated PostgreSQL container remains healthy on 127.0.0.1:15432. Previously recorded PostgreSQL/API/persistence checks remain valid historical results, not new executions in this session. Full API/Nginx Compose integration, real-data container analytics, forecast retrieval and inventory simulation remain blocked by missing application images.

Added explicit serving and development dependency groups without changing version constraints; requirements.txt remains a compatibility development entry point. Offline installed-environment development/forecast pip dry runs completed, and pip check reported no broken requirements. See [dependency groups](DEPENDENCIES.md). Verified fresh Linux/full-ML locks remain deferred; the existing Windows lock is retained. Backend/frontend/browser suites and the full dataset benchmark were not unnecessarily repeated.

Release status: local application and PostgreSQL validation are documented, but Docker integration is incomplete. Restore authenticated registry access through the existing network/proxy setup before retrying image builds. Do not bypass TLS verification. Follow the README one-time Docker preparation on new volumes, then use ordinary startup on those same prepared volumes.
