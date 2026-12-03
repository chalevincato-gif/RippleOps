# CI/CD

The CI workflow runs on pull requests and pushes to main with read-only repository permissions.

- Backend uses Python 3.12, cached pip dependencies, import checks and database-independent pytest.
- Frontend uses Node.js 24 and cached npm downloads, installs from the lockfile, runs Vitest and TypeScript, and builds production assets.
- Integration provisions disposable PostgreSQL 18, upgrades and checks the schema, validates Compose, and exercises API startup and health routes.
- Dependency vulnerability reports are advisory. Review advisory results and applicability before release.

CI uses disposable credentials and does not deploy or publish images. Review pull request check results before a release. [GitHub Actions Python guidance](https://docs.github.com/en/actions/tutorials/build-and-test-code/python)
