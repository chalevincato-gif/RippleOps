# Dependency groups and reproducibility

Python 3.12 is the supported interpreter. Install from the repository root with `python -m pip install -r PATH` using one of these paths:

| Path | Purpose | Reproducibility |
| --- | --- | --- |
| `backend/requirements-serving.txt` | API, database access, migrations and workbook ingestion | Bounded direct requirements; transitive versions unlocked |
| `backend/requirements-development.txt` | Serving plus pytest and HTTPX for development and tests | Same ranges as the prior development installation |
| `backend/requirements.txt` | Compatibility entry point for development | Includes requirements-development.txt |
| `backend/requirements-forecast.txt` | Development plus training, benchmarking and MLflow | Four forecasting/tracking direct dependencies pinned; transitive versions unlocked |
| `backend/requirements-lock.txt` | Previously verified Windows CPython 3.12 serving/test environment | Exact resolved pins; not a Linux or full-ML lock |
| `frontend/package-lock.json` | Frontend development, tests and production build | Install with npm ci on Node.js 24 |

Serving saved database forecast snapshots does not require fitting models. Training or loading serialized model artifacts requires the forecasting stack. The existing backend Docker image intentionally installs the forecasting group so one-time preparation commands work in that image; its dependency policy has not changed.

The group refactor preserves existing version constraints and introduces no upgrades. Offline pip dry-run checks for development and forecasting groups resolved against the installed environment, and pip check passed. These checks are not fresh Linux installation evidence. The prior fresh Windows lock installation remains recorded in [release validation](RELEASE_VALIDATION.md).

Do not turn the workstation's full pip freeze into a portable ML lock: it contains a local PyArrow wheel source and unrelated audit tools. Generate a Linux lock in a clean Python 3.12 image once registry access is restored, validate wheel availability and package consistency, then run the narrow training/model-roundtrip tests before adopting it. Record the resulting image digest and resolved package versions with model runs. Docker base tags and Linux OS packages also remain mutable. No verified Linux/full-ML lock is claimed here.
