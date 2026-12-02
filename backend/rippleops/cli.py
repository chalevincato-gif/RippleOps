import argparse
import json
import sys

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from rippleops.db import DatabaseNotConfigured, get_engine
from rippleops.import_store import DatasetConflict, import_workbook
from rippleops.retail import SOURCE_PATH, DatasetError, download_dataset


def main() -> int:
    parser = argparse.ArgumentParser(description="Acquire and import UCI Online Retail II.")
    parser.add_argument("command", choices=("download", "import"))
    args = parser.parse_args()
    try:
        if args.command == "download":
            print(download_dataset())
        else:
            with Session(get_engine()) as session:
                run, created = import_workbook(session, SOURCE_PATH)
                print(json.dumps({"id": run.id, "created": created, "report": run.quality}, indent=2))
    except FileNotFoundError:
        print("Workbook missing. Run the download command first.", file=sys.stderr)
        return 1
    except (DatasetError, DatasetConflict, DatabaseNotConfigured) as error:
        print(str(error), file=sys.stderr)
        return 1
    except SQLAlchemyError:
        print("Database operation failed. Verify the connection and run Alembic upgrades.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
