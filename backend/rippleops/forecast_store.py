from collections import defaultdict
import logging
import os
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
from pathlib import Path
from time import perf_counter
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from rippleops.db import get_engine
from rippleops.forecast_models import ForecastMetrics, ForecastPrediction, ForecastRun
from rippleops.models import ImportRun, Product

ROOT = Path(os.environ.get(
    "RIPPLEOPS_FORECAST_DIR", Path(__file__).resolve().parents[2] / "data" / "forecast",
)).resolve()


def create_run(session, limit, windows):
    from rippleops.forecast_data import ForecastError, HORIZON, prepare

    imported = session.scalar(select(ImportRun).where(ImportRun.status == "completed")
                              .order_by(ImportRun.id.desc()).limit(1))
    if imported is None:
        raise ForecastError("Import sales data before training.")
    frame, cutoffs, coverage = prepare(session, limit, windows)
    run = ForecastRun(
        import_run_id=imported.id, status="running", started_at=datetime.now(timezone.utc),
        details={"limit": limit, "windows": windows, "revenue_coverage": coverage,
                 "artifact_id": uuid4().hex,
                 "training_start": frame.ds.min().date().isoformat(),
                 "training_end": frame.ds.max().date().isoformat(),
                 "cutoffs": [day.isoformat() for day in cutoffs], "horizon": HORIZON,
                 "validation_ranges": [
                     {"start": (day + timedelta(days=1)).isoformat(),
                      "end": (day + timedelta(days=HORIZON)).isoformat()}
                     for day in cutoffs
                 ],
                 "dataset_sha256": imported.sha256},
    )
    session.add(run)
    session.commit()
    return run, frame, cutoffs


def artifact(run):
    return ROOT / "models" / UUID(hex=run.details["artifact_id"]).hex / "model.joblib"


def _points(frame, *columns):
    return [{"date": row[0].date().isoformat(), **{key: float(value) if value == value else None
            for key, value in zip(columns, row[1:])}}
            for row in frame[["ds", *columns]].itertuples(index=False, name=None)]


def _track(run_id, name, details, metrics, path, benchmark_points):
    from mlflow.tracking import MlflowClient

    # The SQLite store and artifact location both live under the ignored output directory.
    client = MlflowClient(tracking_uri=f"sqlite:///{(ROOT / 'tracking.sqlite').as_posix()}")
    experiment = client.get_experiment_by_name("RippleOps demand")
    experiment_id = experiment.experiment_id if experiment else client.create_experiment(
        "RippleOps demand", artifact_location=(ROOT / "mlflow-artifacts").as_uri(),
    )
    tracked = client.create_run(experiment_id, run_name=f"forecast-{run_id}")
    tracking_id = tracked.info.run_id
    try:
        client.log_param(tracking_id, "selected_model", name)
        client.log_param(tracking_id, "import_run_id", details["import_run_id"])
        client.log_dict(tracking_id, details, "configuration.json")
        client.log_dict(tracking_id, metrics, "metrics.json")
        for row in metrics["overall"]:
            for key in ("mae", "rmse", "wape", "bias", "mase", "training_seconds"):
                if row[key] is not None:
                    client.log_metric(tracking_id, f"{row['model']}.{key}", row[key])
        client.log_artifact(tracking_id, str(path), "model")
        points_path = path.with_name("backtest.csv")
        benchmark_points.to_csv(points_path, index=False)
        client.log_artifact(tracking_id, str(points_path), "evaluation")
    except Exception:
        client.set_terminated(tracking_id, "FAILED")
        raise
    client.set_terminated(tracking_id, "FINISHED")
    return tracking_id


def _variants(forecast, points):
    validation_columns = [key for key in ("y", "predicted", "lower", "upper") if key in points]
    future_columns = [key for key in ("predicted", "lower", "upper") if key in forecast]
    validation = {code: _points(group, *validation_columns)
                  for code, group in points.groupby("unique_id", observed=True)}
    return {code: {"future": _points(group, *future_columns), "validation": validation[code]}
            for code, group in forecast.groupby("unique_id", observed=True)}

def train(run_id, frame, cutoffs, engine=None):
    with Session(engine or get_engine()) as session:
        run = session.get(ForecastRun, run_id)
        try:
            import joblib

            from rippleops.forecast_engine import CONFIG, INTERVAL_LEVEL, benchmark, fit, future_intervals, predict

            start = perf_counter()
            ranking, metrics, points = benchmark(frame, cutoffs)
            models = {}
            variants = defaultdict(dict)
            eligible_codes = set(frame.unique_id)
            for name in ranking:
                try:
                    model = fit(name, frame)
                    candidate = points[points.model == name]
                    forecast = future_intervals(predict(model, name), points, name, metrics.get("profiles"))
                    model_variants = _variants(forecast, candidate)
                    if model_variants.keys() != eligible_codes:
                        raise ValueError("Final prediction is missing products.")
                    for code, variant in model_variants.items():
                        variants[code][name] = variant
                    models[name] = model
                except Exception as error:
                    metrics["failures"][name] = f"Final fit: {type(error).__name__}"
                    logging.getLogger(__name__).exception("Final fit failed for %s", name)
            if not models:
                raise ValueError("All final forecast fits failed.")
            name = next(iter(models))
            path = artifact(run)
            path.parent.mkdir(parents=True, exist_ok=True)
            temporary = path.with_suffix(".tmp")
            joblib.dump({"models": models}, temporary, compress=3)
            temporary.replace(path)
            details = {**run.details, "import_run_id": run.import_run_id, "features": CONFIG,
                       "versions": {package: version(package) for package in
                                    ("mlforecast", "statsforecast", "lightgbm", "mlflow-skinny", "pandas", "numpy")},
                       "training_seconds": perf_counter() - start,
                       "products": len(eligible_codes), "available_models": list(models),
                       "interval_level": INTERVAL_LEVEL}
            details["mlflow_run_id"] = _track(run_id, name, details, metrics, path, points)
            run.details = details
            for code, history in frame.groupby("unique_id", observed=True):
                profile = metrics.get("profiles", {}).get(code, {})
                segment = profile.get("segment")
                alternatives = variants[code]
                chosen = metrics.get("segment_models", {}).get(segment, name)
                if chosen not in alternatives:
                    chosen = name
                session.add(ForecastPrediction(
                    run_id=run_id, product_id=code, series={
                        "history": _points(history.tail(112), "y"),
                        **alternatives[chosen], "model": chosen, "segment": segment,
                        "demand_profile": {"adi": profile.get("adi"), "cv2": profile.get("cv2"),
                                           "zero_frequency": profile.get("zero_rate")},
                        "alternatives": {key: value for key, value in alternatives.items() if key != chosen},
                    },
                ))
            session.add(ForecastMetrics(run_id=run_id, report=metrics))
            run.model = name
            run.status = "completed"
            run.finished_at = datetime.now(timezone.utc)
            session.commit()
        except Exception:
            session.rollback()
            logging.getLogger(__name__).exception("Forecast run %s failed", run_id)
            run.status = "failed"
            run.error = "Training failed. See the backend log for details."
            run.finished_at = datetime.now(timezone.utc)
            session.commit()
        return run.status


def completed_run(session, run_id=None):
    query = select(ForecastRun).where(ForecastRun.status == "completed")
    if run_id is not None:
        query = query.where(ForecastRun.id == run_id)
    return session.scalar(query.order_by(ForecastRun.id.desc()).limit(1))


def products(session, run_id):
    return [{"product_id": code, "description": description} for code, description in session.execute(
        select(ForecastPrediction.product_id, Product.description)
        .join(Product, Product.stock_code == ForecastPrediction.product_id)
        .where(ForecastPrediction.run_id == run_id).order_by(ForecastPrediction.product_id)
    )]


def regenerate(session, run):
    path = artifact(run)
    if not path.is_file():
        raise FileNotFoundError(path)

    from rippleops.forecast_engine import load_model, predict

    artifact_data = load_model(path)
    models = artifact_data["models"] if isinstance(artifact_data, dict) else {run.model: artifact_data}
    rows = session.scalars(select(ForecastPrediction).where(ForecastPrediction.run_id == run.id)).all()
    for name, model in models.items():
        forecast = predict(model, name)
        points = {code: _points(group, "predicted") for code, group in forecast.groupby("unique_id", observed=True)}
        if points.keys() != {row.product_id for row in rows}:
            raise ValueError("Saved model product set does not match its forecast run.")
        for row in rows:
            series = row.series
            old = series if series.get("model", run.model) == name else series["alternatives"][name]
            previous = {point["date"]: point for point in old["future"]}
            future = points[row.product_id]
            for point in future:
                prior = previous.get(point["date"], {})
                if prior.get("lower") is not None and prior.get("upper") is not None:
                    shift = point["predicted"] - prior["predicted"]
                    point.update(lower=max(0, prior["lower"] + shift), upper=max(0, prior["upper"] + shift))
            if old is series:
                row.series = {**series, "future": future}
            else:
                row.series = {**series, "alternatives": {**series["alternatives"], name: {**old, "future": future}}}
    session.commit()
