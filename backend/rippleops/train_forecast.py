import argparse
import logging

from sqlalchemy.orm import Session

from rippleops.db import get_engine
from rippleops.forecast_data import ForecastError
from rippleops.forecast_store import create_run, train


def main():
    parser = argparse.ArgumentParser(description="Benchmark and train a demand forecast.")
    parser.add_argument("--limit", type=int, default=100, choices=range(1, 501), metavar="1-500")
    parser.add_argument("--windows", type=int, default=3, choices=range(1, 4))
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    try:
        with Session(get_engine()) as session:
            run, frame, cutoffs = create_run(session, args.limit, args.windows)
            run_id = run.id
    except ForecastError as error:
        parser.exit(1, f"{error}\n")
    print(f"Training forecast run {run_id} on {frame.unique_id.nunique()} products", flush=True)
    status = train(run_id, frame, cutoffs)
    print(f"Forecast run {run_id} {status}")
    return int(status != "completed")


if __name__ == "__main__":
    raise SystemExit(main())
