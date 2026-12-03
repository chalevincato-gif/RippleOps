from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pickle import UnpicklingError
from threading import BoundedSemaphore
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from rippleops.db import get_session
from rippleops import forecast_store as store
from rippleops.forecast_models import ForecastMetrics, ForecastPrediction, ForecastRun

router = APIRouter(prefix="/api/forecast", tags=["forecast"])
Database = Annotated[Session, Depends(get_session)]
RunId = Annotated[int | None, Query(gt=0)]
worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="forecast")
slot = BoundedSemaphore()


class TrainRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    limit: int = Field(default=100, ge=1, le=300)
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


class Series(BaseModel):
    run: Run
    history: list[Point]
    validation: list[Point]
    future: list[Point]


class Metric(BaseModel):
    model: str
    mae: float
    rmse: float
    wape: float | None
    bias: float
    mase: float | None
    products: int
    predictions: int
    training_seconds: float | None = None
    cutoff: str | None = None
    unique_id: str | None = None


class Metrics(BaseModel):
    run: Run | None
    overall: list[Metric] = Field(default_factory=list)
    windows: list[Metric] = Field(default_factory=list)
    failures: dict[str, str] = Field(default_factory=dict)
    products: list[Metric] = Field(default_factory=list)


@router.post("/train", status_code=202)
def start_training(body: TrainRequest, session: Database) -> Run:
    try:
        from rippleops.forecast_data import ForecastError
    except ImportError as error:
        raise HTTPException(503, "Install the forecasting dependencies before training.") from error

    if not slot.acquire(blocking=False):
        raise HTTPException(409, "Training is already in progress.")
    try:
        run, frame, cutoffs = store.create_run(session, body.limit, body.windows)
        future = worker.submit(store.train, run.id, frame, cutoffs, session.get_bind())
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
def metrics(session: Database, run_id: RunId = None) -> Metrics:
    run = _completed(session, run_id)
    return Metrics(run=run, **session.get(ForecastMetrics, run.id).report) if run else Metrics(run=None)


@router.get("/results")
def results(session: Database, run_id: RunId = None) -> Result:
    run = _completed(session, run_id)
    return Result(run=run, products=store.products(session, run.id) if run else [])


@router.get("/products/{product_id}")
def history(product_id: Annotated[str, Path(min_length=1, max_length=64)], session: Database,
            run_id: RunId = None) -> Series:
    run = _completed(session, run_id)
    row = session.get(ForecastPrediction, (run.id, product_id)) if run else None
    if row is None:
        raise HTTPException(404, "Forecast unavailable for this product.")
    return Series(run=run, **row.series)


class PredictRequest(BaseModel):
    run_id: int | None = Field(default=None, gt=0)


@router.post("/run")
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
