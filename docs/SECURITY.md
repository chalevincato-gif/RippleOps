# Security

Compose defaults to demo mode. Demo mode allows historical analytics, prepared forecasts, model evaluation and in-memory simulations, and rejects import, training and forecast regeneration even with an administrative token. The database and API are private within the default Compose network layout. The frontend only receives sanitized status and error responses.

Set RIPPLEOPS_MODE=development and a strong RIPPLEOPS_ADMIN_TOKEN to enable protected operations. Send it as a Bearer token over a trusted connection. The training form keeps it only in component memory. Alternatively, set RIPPLEOPS_ALLOW_UNAUTHENTICATED_ADMIN=true for isolated local development. The default denies unconfigured administrative HTTP operations. The local operator CLI is an explicit setup path with direct database access.

Keep .env, database credentials, raw workbooks and trained artifacts outside Git. Restrict artifact-directory writes to trusted operators. Joblib loading executes Python deserialization. Demo forecast reads use snapshots and do not load model files. Do not load artifacts from untrusted sources.

The default deployment uses a same-origin API proxy. For split origins, set RIPPLEOPS_CORS_ORIGINS to a JSON list of explicit origins. CORS is a browser control. Network access and administrative authentication still apply. Database connections and PostgreSQL HTTP request statements have configurable timeouts. The supervised import and training CLI commands use separate sessions without the HTTP statement limit. The production container uses structured application request logs with Uvicorn access logging disabled.

Use HTTPS and ingress controls beyond loopback. Revisit database roles and backup access before operating a shared service. Dependency audits in CI are advisory. Review their results alongside image and OS dependency updates.

## Release review (12 December 2026)

The 7 reachable Git revisions and current tracked files were scanned for AWS access-key, GitHub token, OpenAI-style token and private-key signatures; no matches were found. This pattern scan cannot establish the absence of all secrets. Tracked environment-file history contained .env.example and Alembic env.py, not a committed .env.

The backend suite passed 56 tests, including administrative access, demo write rejection, explicit CORS origins, sanitized errors, readiness and model serialization. Python pip check reported no broken requirements. The frontend npm audit reported zero vulnerabilities. Python vulnerability auditing was attempted separately; consult the release validation report for its final result. Dependency constraints for the core Python stack are ranges rather than a complete reproducible lock; record the resolved environment when reproducing a benchmark.

SQLAlchemy queries bind user values; the PostgreSQL statement-timeout interpolation uses a validated bounded integer. Authentication uses constant-time token comparison. Public demo reads use saved forecast snapshots; operators must continue to treat joblib model artifacts as executable trusted inputs. No credentials were changed during this review.

The installed-environment Python vulnerability audit completed with exit 1: 12 advisory rows affecting only pip 25.0.1 (including duplicate advisory IDs); the newest listed fix is pip 26.2.0. No other installed package was reported vulnerable. Upgrade the installer in a fresh environment and rerun the audit before release; this audit does not cover container operating-system packages.
