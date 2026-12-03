import argparse
import json
import sys

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from rippleops.db import DatabaseNotConfigured, get_engine
from rippleops.import_store import DatasetConflict, import_workbook
from rippleops.retail import SOURCE_PATH, DatasetError, download_dataset


def main() -> int:
    parser = argparse.ArgumentParser(description="Acquire and import UCI Online Retail II.")
    parser.add_argument("command", choices=("download", "import", "demo-check"))
    args = parser.parse_args()
    try:
        if args.command == "download":
            print(download_dataset())
        elif args.command == "demo-check":
            from rippleops.forecast_models import ForecastMetrics, ForecastPrediction
            from rippleops.forecast_store import completed_run
            from rippleops.models import DailyProductSales

            with Session(get_engine()) as session:
                run = completed_run(session)
                has_sales = session.scalar(select(DailyProductSales.day).limit(1)) is not None
                metrics = session.get(ForecastMetrics, run.id) if run else None
                prediction = session.scalar(select(ForecastPrediction).where(
                    ForecastPrediction.run_id == run.id).limit(1)) if run else None
                if not (has_sales and metrics and metrics.report.get("overall") and
                        prediction and prediction.series.get("future")):
                    print("Demo data is incomplete. Import the workbook and train a forecast.", file=sys.stderr)
                    return 1
                print(json.dumps({"demo_ready": True, "forecast_run_id": run.id, "model": run.model}))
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
