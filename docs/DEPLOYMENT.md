# Deployment

The default Compose stack runs an unprivileged Nginx frontend, an unprivileged Python API, PostgreSQL 18, and a one-shot Alembic migration service. The API starts after the database is healthy and migration succeeds. Nginx publishes port 8080 on loopback and proxies /api to the private backend. Postgres has no host port. The [SQLite demo launcher](DEMO_GUIDE.md) serves prepared data for local development on loopback. Use PostgreSQL for deployments.

1. Check `docker info --format '{{.DockerRootDir}}'` and available space on the drive holding Docker data before building. On Docker Desktop check the location of its virtual disk as well. This project requires no changes to global settings.
2. Copy `.env.example` to `.env`. Set `POSTGRES_PASSWORD` to a strong random URL-safe hex value. Use `docker compose config --quiet` to validate without printing resolved secrets.
3. Prepare data and forecasts once using the [Docker setup commands](../README.md#docker). Then run `docker compose up -d`, check `docker compose ps`, and open http://localhost:8080.
4. Monitor `/api/health` for process liveness and `/api/ready` for database and migration readiness. Readiness can pass before demo data is seeded. Use `demo-check` for data readiness.

Compose mounts dedicated PostgreSQL, raw workbook and forecast volumes. The raw workbook and source archive are approximately 44 MiB each. The local SQLite verification database with 1.07 million source rows was over 300 MiB before the expanded forecast reports. PostgreSQL size, build layers, tracking logs and artifacts vary by environment and model cohort. Keep multiple GiB of buffer for image build cache, database growth and updates. Build contexts exclude local data, artifacts and environment files. Retain volumes across container recreation and include the database and forecast storage in backups.

Keep public access behind an HTTPS reverse proxy with appropriate access controls. Configure `RIPPLEOPS_BIND_ADDRESS` and `RIPPLEOPS_HTTP_PORT` when changing ingress. Existing external database deployments should use separate migration and application roles and grant only the necessary permissions. Compose's bootstrap role is suitable for local setup. Use the same data and artifact paths after recovery so historical database records still match their local models.

This workstation validated Compose configuration without a running Docker daemon. Container build, image size and live startup remain to be verified on an available engine. [FastAPI container guidance](https://fastapi.tiangolo.com/deployment/docker/) · [Docker Compose reference](https://docs.docker.com/compose/)

## Release validation (12 December 2026)

The Docker-enabled follow-up supersedes the daemon blocker recorded below: Engine 29.6.1 is now available, and Docker data resides on D:. Compose configuration passed. Isolated PostgreSQL 18 passed migrations, schema consistency, nonempty API smoke, persistence and connection recovery after restart. Application image builds were attempted but blocked by Docker Hub EOF/token-request timeouts. Full container startup and Nginx proxy validation are still pending. See [release validation](RELEASE_VALIDATION.md#docker-enabled-follow-up) for actual test results and storage details.

Docker CLI 29.6.1 is installed. A check outside the sandbox selected the desktop-linux context but failed to connect to npipe:////./pipe/dockerDesktopLinuxEngine because the named pipe does not exist. The Docker Desktop Linux daemon is unavailable. Image builds, live PostgreSQL migrations, service health, proxy communication and persistence have therefore not been verified in this release check.

Static inspection confirms that only the frontend port is published (127.0.0.1:8080 by default); PostgreSQL uses an internal network and no host port. Database health gates migrations, and successful migrations gate API startup. For future validation use an isolated project, for example docker compose -p rippleops-release-validation, with a separate HTTP port and fresh project-scoped volumes. Never use down -v or remove existing volumes.
