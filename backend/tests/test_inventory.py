from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from rippleops.inventory import Assumptions, Demand, estimate_demand, recommend, simulate
from rippleops.inventory_api import get_session, router


def test_lead_time_error_blocks_and_safety_stock():
    future = [{"predicted": 4}] * 28
    validation = [{"predicted": 4, "y": 6}] * 28
    demand = estimate_demand(future, validation, 7)
    assert demand == Demand(28, 14, "backtest_lead_time_errors")
    plan = recommend(Assumptions(current_stock=20), demand)
    assert plan.safety_stock == 24
    assert plan.reorder_point == 52
    assert plan.suggested_quantity == 32
    outcome = simulate(Assumptions(current_stock=20), demand, plan)
    assert outcome[2].stockout_units == 32
    assert outcome[0].projected_stock_after_receipt == 48


def test_moq_and_budget_use_decimal_arithmetic():
    demand = Demand(10, 0, "unavailable")
    plan = recommend(Assumptions(current_stock=0, budget="0.30", unit_cost="0.10",
                                 minimum_order_quantity=3), demand)
    assert plan.suggested_quantity == 3
    assert plan.purchase_cost == 0.30
    assert plan.remaining_budget == 0
    assert plan.budget_limited
    assert recommend(Assumptions(current_stock=0, budget=1), demand).suggested_quantity == 0


def test_prediction_interval_fallback_and_horizon_validation():
    future = [{"predicted": 4, "lower": 2, "upper": 6}] * 2
    demand = estimate_demand(future, [], 2)
    assert demand.expected == 8
    assert demand.source == "daily_prediction_intervals"
    assert demand.sigma == pytest.approx(1.7195, rel=0.001)
    with pytest.raises(ValueError):
        estimate_demand(future, [], 3)


def test_inventory_api_defaults_and_missing_forecast(monkeypatch):
    monkeypatch.setattr("rippleops.inventory_api.completed_run", lambda *_: None)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_session] = lambda: object()
    with TestClient(app) as client:
        defaults = client.get("/api/inventory/assumptions").json()
        assert defaults["synthetic"] is True
        assert defaults["assumptions"]["unit_cost"] == 2.50
        body = {"product_id": "unknown", "assumptions": defaults["assumptions"]}
        assert client.post("/api/inventory/recommendation", json=body).status_code == 404
        body["assumptions"]["lead_time_days"] = 29
        assert client.post("/api/inventory/scenarios", json=body).status_code == 422

def test_inventory_api_uses_selected_product_model(monkeypatch):
    from types import SimpleNamespace

    run = SimpleNamespace(id=5, model="Global", details={})
    monkeypatch.setattr("rippleops.inventory_api.completed_run", lambda *_: run)
    row = SimpleNamespace(series={
        "model": "ProductModel",
        "future": [{"predicted": 4}] * 28,
        "validation": [{"predicted": 4, "y": 6}] * 28,
    })
    queries = []

    def get(_, key):
        queries.append(key)
        return row

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_session] = lambda: SimpleNamespace(get=get)
    with TestClient(app) as client:
        body = {"product_id": "P-1", "run_id": 5, "assumptions": {"current_stock": 20}}
        response = client.post("/api/inventory/recommendation", json=body).raise_for_status().json()
        assert response["expected_lead_time_demand"] == 28
        assert response["model"] == "ProductModel"
        assert response["purchase_cost"] == 80
        outcome = client.post("/api/inventory/scenarios", json=body).raise_for_status().json()
        assert outcome["synthetic"] is True
        assert outcome["scenarios"][2]["stockout_units"] == 32
        assert queries == [(5, "P-1"), (5, "P-1")]
