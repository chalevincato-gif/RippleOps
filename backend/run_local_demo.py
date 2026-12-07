"""Start a loopback API against existing, migrated demo data."""

import argparse
import os
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FORECAST_DIR = ROOT / "data" / "forecast"
DEFAULT_DATABASE = FORECAST_DIR / "demo.sqlite"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, help="Path to a prepared SQLite database")
    parser.add_argument("--port", type=int, default=8000, help="API port on 127.0.0.1 (default: 8000)")
    parser.add_argument("--check", action="store_true", help="Verify the database without starting the API")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")

    database = args.database or DEFAULT_DATABASE
    if args.database is None and not database.is_file():
        snapshots = [path for path in FORECAST_DIR.glob("release-runtime-*.sqlite") if path.is_file()]
        if len(snapshots) != 1:
            parser.error("Expected data/forecast/demo.sqlite or one prepared release-runtime snapshot. "
                         "Specify --database PATH or see docs/DEMO_GUIDE.md.")
        database = snapshots[0]
    if not database.is_file():
        parser.error(f"Prepared database does not exist: {database}")

    database = database.resolve()
    os.chdir(ROOT)
    os.environ["RIPPLEOPS_DATABASE_URL"] = f"sqlite:///{database.as_uri()}?mode=ro&uri=true"
    os.environ["RIPPLEOPS_MODE"] = "demo"

    import uvicorn
    from alembic.migration import MigrationContext
    from sqlalchemy.exc import SQLAlchemyError
    from sqlalchemy.orm import Session

    from rippleops.api import migration_heads
    from rippleops.cli import check_demo
    from rippleops.db import get_engine

    try:
        with Session(get_engine()) as session:
            current = frozenset(MigrationContext.configure(session.connection()).get_current_heads())
            if current != migration_heads():
                print("The SQLite database is missing current Alembic revisions. "
                      "Select a migrated snapshot. See docs/DEMO_GUIDE.md.", file=sys.stderr)
                return 1
            if check_demo(session):
                return 1
    except SQLAlchemyError:
        print("Cannot read the prepared SQLite database. Verify the file and permissions.", file=sys.stderr)
        return 1

    print(f"Prepared demo database: {database}", flush=True)
    if not args.check:
        uvicorn.run("rippleops.main:app", host="127.0.0.1", port=args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
