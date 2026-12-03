# Security

Compose defaults to demo mode. Demo mode allows historical analytics, prepared forecasts, model evaluation and in-memory simulations, and rejects import, training and forecast regeneration even with an administrative token. The database and API are private within the default Compose network layout. The frontend only receives sanitized status and error responses.

Set RIPPLEOPS_MODE=development and a strong RIPPLEOPS_ADMIN_TOKEN to enable protected operations. Send it as a Bearer token over a trusted connection. The training form keeps it only in component memory. Alternatively, set RIPPLEOPS_ALLOW_UNAUTHENTICATED_ADMIN=true for isolated local development. The default denies unconfigured administrative HTTP operations. The local operator CLI is an explicit setup path with direct database access.

Keep .env, database credentials, raw workbooks and trained artifacts outside Git. Restrict artifact-directory writes to trusted operators. Joblib loading executes Python deserialization. Demo forecast reads use snapshots and do not load model files. Do not load artifacts from untrusted sources.

The default deployment uses a same-origin API proxy. For split origins, set RIPPLEOPS_CORS_ORIGINS to a JSON list of explicit origins. CORS is a browser control. Network access and administrative authentication still apply. Database connections and PostgreSQL HTTP request statements have configurable timeouts. The supervised import and training CLI commands use separate sessions without the HTTP statement limit. The production container uses structured application request logs with Uvicorn access logging disabled.

Use HTTPS and ingress controls beyond loopback. Revisit database roles and backup access before operating a shared service. Dependency audits in CI are advisory. Review their results alongside image and OS dependency updates.
