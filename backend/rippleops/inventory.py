from dataclasses import dataclass
from decimal import Decimal
from math import ceil, sqrt
from statistics import NormalDist
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MAX_LEAD_TIME = 28


class Assumptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lead_time_days: int = Field(default=7, ge=1, le=MAX_LEAD_TIME)
    service_level: float = Field(default=0.95, ge=0.5, le=0.999)
    current_stock: int = Field(default=100, ge=0, le=10**9)
    minimum_order_quantity: int = Field(default=12, ge=1, le=10**9)
    budget: Decimal = Field(default=Decimal("500"), ge=0, le=10**9, decimal_places=2)
    unit_cost: Decimal = Field(default=Decimal("2.50"), ge=Decimal("0.01"), le=10**9, decimal_places=2)


@dataclass(frozen=True)
class Demand:
    expected: float
    sigma: float
    source: Literal["backtest_lead_time_errors", "daily_prediction_intervals", "unavailable"]


@dataclass(frozen=True)
class Replenishment:
    expected_lead_time_demand: float
    safety_stock: int
    reorder_point: int
    suggested_quantity: int
    purchase_cost: float
    remaining_budget: float
    budget_limited: bool


@dataclass(frozen=True)
class Scenario:
    name: str
    lead_time_demand: float
    stockout_units: float
    excess_stock_units: float
    projected_stock_after_receipt: float


def estimate_demand(future, validation, days: int, level: float = 0.90, fold_days: int = 28) -> Demand:
    points = future[:days]
    if len(points) != days or any(point.get("predicted") is None for point in points):
        raise ValueError("Forecast does not cover the assumed lead time.")
    expected = sum(point["predicted"] for point in points)

    # Use non-overlapping blocks within each 28-day validation origin.
    errors = []
    for start in range(0, len(validation), fold_days):
        fold = validation[start:start + fold_days]
        for offset in range(0, len(fold) - days + 1, days):
            block = fold[offset:offset + days]
            if all(point.get("y") is not None and point.get("predicted") is not None for point in block):
                errors.append(sum(point["y"] - point["predicted"] for point in block))
    if len(errors) >= 3:
        # RMSE retains the effect of systematic bias.
        return Demand(expected, sqrt(sum(error**2 for error in errors) / len(errors)),
                      "backtest_lead_time_errors")
    if all(point.get("lower") is not None and point.get("upper") is not None for point in points):
        z = NormalDist().inv_cdf((1 + level) / 2)
        sigma = sqrt(sum((max(point["predicted"] - point["lower"],
                              point["upper"] - point["predicted"]) / z)**2 for point in points))
        return Demand(expected, sigma, "daily_prediction_intervals")
    return Demand(expected, 0.0, "unavailable")


def recommend(assumptions: Assumptions, demand: Demand) -> Replenishment:
    safety = ceil(NormalDist().inv_cdf(assumptions.service_level) * demand.sigma)
    reorder = ceil(demand.expected) + safety
    shortfall = max(reorder - assumptions.current_stock, 0)
    desired = max(shortfall, assumptions.minimum_order_quantity) if shortfall else 0
    affordable = int(assumptions.budget // assumptions.unit_cost)
    quantity = min(desired, affordable) if affordable >= assumptions.minimum_order_quantity else 0
    cost = quantity * assumptions.unit_cost
    return Replenishment(demand.expected, safety, reorder, quantity, float(cost),
                         float(assumptions.budget - cost), quantity < desired)


def simulate(assumptions: Assumptions, demand: Demand, replenishment: Replenishment) -> list[Scenario]:
    base = demand.expected
    buffer = replenishment.safety_stock
    scenarios = []
    for name, units in (("Lower demand", max(0, base - buffer)), ("Expected demand", base),
                        ("Higher demand", base + buffer)):
        shortage = max(0, units - assumptions.current_stock)
        before_receipt = max(0, assumptions.current_stock - units)
        after_receipt = before_receipt + replenishment.suggested_quantity
        scenarios.append(Scenario(name, units, shortage,
                                  max(0, after_receipt - replenishment.reorder_point), after_receipt))
    return scenarios
