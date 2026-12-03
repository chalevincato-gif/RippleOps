from dataclasses import asdict
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_serializer
from sqlalchemy.orm import Session

from rippleops.db import get_session
from rippleops.forecast_models import ForecastPrediction
from rippleops.forecast_store import completed_run
from rippleops.inventory import Assumptions, Replenishment, Scenario, estimate_demand, recommend, simulate

router = APIRouter(prefix="/api/inventory", tags=["inventory"])
Database = Annotated[Session, Depends(get_session)]


class AssumptionValues(Assumptions):
    @field_serializer("budget", "unit_cost", when_used="json")
    def serialize_amount(self, value):
        return float(value)


class Defaults(BaseModel):
    synthetic: Literal[True] = True
    currency: Literal["GBP"] = "GBP"
    assumptions: AssumptionValues = Field(default_factory=AssumptionValues)


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")
    product_id: str = Field(min_length=1, max_length=64)
    run_id: int | None = Field(default=None, gt=0)
    assumptions: Assumptions


class Recommendation(BaseModel):
    synthetic: Literal[True] = True
    currency: Literal["GBP"] = "GBP"
    product_id: str
    run_id: int
    model: str
    expected_lead_time_demand: float
    safety_stock: int
    reorder_point: int
    suggested_quantity: int
    purchase_cost: float
    remaining_budget: float
    budget_limited: bool
    uncertainty_source: Literal["backtest_lead_time_errors", "daily_prediction_intervals", "unavailable"]


class Scenarios(BaseModel):
    synthetic: Literal[True] = True
    scenarios: list[Scenario]


def inputs(body: Request, session: Session):
    run = completed_run(session, body.run_id)
    row = session.get(ForecastPrediction, (run.id, body.product_id)) if run else None
    if row is None:
        raise HTTPException(404, "Forecast unavailable for this product.")
    series = row.series
    try:
        demand = estimate_demand(series["future"], series["validation"], body.assumptions.lead_time_days,
                                 run.details.get("interval_level", 0.90))
    except ValueError as error:
        raise HTTPException(409, str(error)) from error
    return run, series.get("model") or run.model, demand


@router.get("/assumptions")
def assumptions() -> Defaults:
    return Defaults()


@router.post("/recommendation")
def recommendation(body: Request, session: Database) -> Recommendation:
    run, model, demand = inputs(body, session)
    plan = recommend(body.assumptions, demand)
    return Recommendation(product_id=body.product_id, run_id=run.id, model=model,
                          uncertainty_source=demand.source, **asdict(plan))


@router.post("/scenarios")
def scenarios(body: Request, session: Database) -> Scenarios:
    _, _, demand = inputs(body, session)
    plan = recommend(body.assumptions, demand)
    return Scenarios(scenarios=simulate(body.assumptions, demand, plan))
