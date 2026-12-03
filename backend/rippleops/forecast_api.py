from collections import defaultdict
from datetime import datetime
from pickle import UnpicklingError
from threading import BoundedSemaphore
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from rippleops.access import require_admin
from rippleops.db import get_session
from rippleops import forecast_store as store
from rippleops.forecast_models import ForecastMetrics, ForecastPrediction, ForecastRun

router = APIRouter(prefix="/api/forecast", tags=["forecast"])
Database = Annotated[Session, Depends(get_session)]
RunId = Annotated[int | None, Query(gt=0)]
slot = BoundedSemaphore()


class TrainRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    limit: int = Field(default=100, ge=1, le=500)
    windows: int = Field(default=3, ge=1, le=3)


class Run(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    status: str
    model: str | None
    started_at: datetime
    finished_at: datetime | None
    error: str | None
    details: dict


class ProductOption(BaseModel):
    product_id: str
    description: str | None


class Result(BaseModel):
    run: Run | None
    products: list[ProductOption]


class Point(BaseModel):
    date: str
    y: float | None = None
    predicted: float | None = None
    lower: float | None = None
    upper: float | None = None


class Series(BaseModel):
    run: Run
    history: list[Point]
    validation: list[Point]
    future: list[Point]
    segment: str | None = None
    model: str | None = None
    available_models: list[str] = Field(default_factory=list)


class Score(BaseModel):
    mae: float
    rmse: float
    wape: float | None
    bias: float
    mase: float | None
    products: int
    predictions: int


class Metric(Score):
    model: str
    training_seconds: float | None = None
    cutoff: str | None = None
    unique_id: str | None = None
    segment: str | None = None
    horizon: int | None = None
    lead_week: int | None = None
    frequency: str | None = None
    volume: str | None = None
    actual_units: float | None = None
    zero_frequency: float | None = None


class Metrics(BaseModel):
    run: Run | None
    overall: list[Metric] = Field(default_factory=list)
    windows: list[Metric] = Field(default_factory=list)
    failures: dict[str, str] = Field(default_factory=dict)
    products: list[Metric] = Field(default_factory=list)
    product_ids: list[str] = Field(default_factory=list)


class SegmentSummary(BaseModel):
    segment: str
    products: int
    zero_frequency: float | None = None
    training_units: float | None = None


class Segments(BaseModel):
    run: Run | None
    segments: list[SegmentSummary] = Field(default_factory=list)


class IntervalMetric(BaseModel):
    model: str
    coverage: float
    predictions: int
    level: float | None = None
    mean_width: float | None = None


class Comparison(BaseModel):
    run: Run | None
    overall: list[Metric] = Field(default_factory=list)
    weekly: list[Metric] = Field(default_factory=list)
    horizons: list[Metric] = Field(default_factory=list)
    segments: list[Metric] = Field(default_factory=list)
    frequency: list[Metric] = Field(default_factory=list)
    volume: list[Metric] = Field(default_factory=list)
    intervals: list[IntervalMetric] = Field(default_factory=list)
    policy: dict[str, str] = Field(default_factory=dict)
    policy_backtest: Score | None = None
    global_backtest: Score | None = None
    failures: dict[str, str] = Field(default_factory=dict)


class Diagnostics(BaseModel):
    run: Run
    product_id: str
    segment: str | None
    metrics: list[Metric]
    zero_frequency: float | None = None
    adi: float | None = None
    cv2: float | None = None


@router.post("/train", status_code=202, dependencies=[Depends(require_admin)])
def start_training(body: TrainRequest, session: Database, request: Request) -> Run:
    try:
        from rippleops.forecast_data import ForecastError
    except ImportError as error:
        raise HTTPException(503, "Install the forecasting dependencies before training.") from error

    if not slot.acquire(blocking=False):
        raise HTTPException(409, "Training is already in progress.")
    try:
        run, frame, cutoffs = store.create_run(session, body.limit, body.windows)
        future = request.app.state.forecast_worker.submit(store.train, run.id, frame, cutoffs, session.get_bind())
    except ForecastError as error:
        slot.release()
        raise HTTPException(409, str(error)) from error
    except Exception:
        slot.release()
        raise
    future.add_done_callback(lambda _: slot.release())
    return Run.model_validate(run)


@router.get("/models", response_model=list[Run])
def model_runs(session: Database, limit: Annotated[int, Query(ge=1, le=100)] = 20,
               offset: Annotated[int, Query(ge=0)] = 0):
    return session.scalars(select(ForecastRun).order_by(ForecastRun.id.desc()).offset(offset).limit(limit)).all()


def _completed(session, run_id):
    run = store.completed_run(session, run_id)
    if run_id is not None and run is None:
        raise HTTPException(404, "Completed forecast run not found.")
    return run


@router.get("/metrics")
def metrics(session: Database, run_id: RunId = None, include_products: bool = True) -> Metrics:
    run = _completed(session, run_id)
    report = _report(session, run)
    if not include_products:
        product_ids = sorted({row["unique_id"] for row in report.get("products", [])})
        report = {**report, "products": [], "product_ids": product_ids}
    return Metrics(run=run, **report)


@router.get("/results")
def results(session: Database, run_id: RunId = None) -> Result:
    run = _completed(session, run_id)
    return Result(run=run, products=store.products(session, run.id) if run else [])


def _report(session, run):
    if run is None:
        return {}
    report = session.get(ForecastMetrics, run.id)
    return report.report if report else {}


@router.get("/segments")
def segments(session: Database, run_id: RunId = None) -> Segments:
    run = _completed(session, run_id)
    groups = defaultdict(list)
    for profile in _report(session, run).get("profiles", {}).values():
        groups[profile["segment"]].append(profile)
    return Segments(run=run, segments=[
        SegmentSummary(segment=segment, products=len(rows),
                       zero_frequency=sum(row["zero_rate"] for row in rows) / len(rows),
                       training_units=sum(row["units"] for row in rows))
        for segment, rows in sorted(groups.items())
    ])


@router.get("/comparison")
def comparison(session: Database, run_id: RunId = None) -> Comparison:
    run = _completed(session, run_id)
    report = _report(session, run)
    return Comparison(run=run, **{
        **report, "policy": report.get("segment_models", {}),
        "policy_backtest": report.get("policy"), "global_backtest": report.get("policy_global"),
    })


ProductId = Annotated[str, Path(min_length=1, max_length=64)]


def _product(session, product_id, run_id):
    run = _completed(session, run_id)
    row = session.get(ForecastPrediction, (run.id, product_id)) if run else None
    if row is None:
        raise HTTPException(404, "Forecast unavailable for this product.")
    return run, row.series


@router.get("/products/{product_id}/diagnostics")
def diagnostics(product_id: ProductId, session: Database, run_id: RunId = None) -> Diagnostics:
    run, series = _product(session, product_id, run_id)
    rows = [row for row in _report(session, run).get("products", []) if row["unique_id"] == product_id]
    return Diagnostics(run=run, product_id=product_id, segment=series.get("segment"),
                       metrics=rows, **series.get("demand_profile", {}))


@router.get("/products/{product_id}")
def history(product_id: ProductId, session: Database, run_id: RunId = None,
            model: Annotated[str | None, Query(max_length=64)] = None) -> Series:
    run, series = _product(session, product_id, run_id)
    default = series.get("model", run.model)
    alternatives = series.get("alternatives", {})
    available = list(dict.fromkeys(name for name in (default, *alternatives) if name))
    if model is not None and model not in available:
        raise HTTPException(404, "Forecast model unavailable for this product.")
    selected = alternatives.get(model, series)
    return Series(run=run, history=series["history"], validation=selected["validation"],
                  future=selected["future"], segment=series.get("segment"),
                  model=model or default, available_models=available)


class PredictRequest(BaseModel):
    run_id: int | None = Field(default=None, gt=0)


@router.post("/run", dependencies=[Depends(require_admin)])
def run_prediction(body: PredictRequest, session: Database) -> Result:
    run = _completed(session, body.run_id)
    if run is None:
        raise HTTPException(409, "Train a model first.")
    try:
        store.regenerate(session, run)
    except FileNotFoundError as error:
        raise HTTPException(409, "Model artifact missing. Train a new model.") from error
    except (OSError, ImportError, ValueError, EOFError, KeyError, UnpicklingError) as error:
        raise HTTPException(409, "Model artifact could not be loaded. Train a new model.") from error
    return Result(run=run, products=store.products(session, run.id))
