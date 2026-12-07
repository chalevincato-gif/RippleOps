from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from rippleops.db import Base, get_session
from rippleops.main import app
from rippleops.models import DailyProductSales, ImportRun, Product, SalesTransaction


@pytest.fixture
def database():
    engine = create_engine(
        "sqlite+pysqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    Base.metadata.create_all(engine)
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def client(database):
    def session_override():
        with Session(database) as session:
            yield session

    app.dependency_overrides[get_session] = session_override
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_session)


@pytest.fixture
def populated(database, client):
    january = date(2010, 1, 30)
    february = date(2010, 2, 2)
    with Session(database) as session:
        run = ImportRun(
            source_url="https://example.test/dataset", sha256="0" * 64,
            status="completed", started_at=datetime.now(timezone.utc),
        )
        session.add_all([run, Product(stock_code="A", description="Alpha"), Product(stock_code="B"), Product(stock_code="C")])
        session.flush()
        lines = [
            ("A", "1", january, 150, "2.0000", "sale", False),
            ("B", "1", january, 12, "100.0000", "sale", False),
            ("A", "1", january, 150, "2.0000", "sale", True),
            ("A", "2", february, 3, "2.0000", "sale", False),
            ("A", "C1", february, -4, "2.0000", "cancelled", False),
            ("C", "C2", february, 1, "2.0000", "cancelled", False),
        ]
        for index, (code, invoice, day, units, price, kind, duplicate) in enumerate(lines, start=2):
            session.add(SalesTransaction(
                import_run_id=run.id, sheet="Test", row_number=index, product_code=code,
                invoice=invoice, invoice_date=datetime(day.year, day.month, day.day, 23, 59, 59),
                quantity=units, unit_price=Decimal(price), kind=kind, is_duplicate=duplicate, issues=[],
            ))
        daily = [
            ("A", january, 150, 0, "300", "0", 1, 0, 0),
            ("B", january, 12, 0, "1200", "0", 1, 0, 0),
            ("A", february, 3, 4, "6", "8", 1, 1, 1),
            ("C", february, 0, 0, "0", "0", 0, 0, 1),
        ]
        for code, day, gross_units, returned_units, gross, returned, sales, returns, cancelled in daily:
            session.add(DailyProductSales(
                product_code=code, day=day, gross_units=gross_units, returned_units=returned_units,
                gross_revenue=Decimal(gross), returned_value=Decimal(returned), sale_lines=sales,
                return_lines=returns, cancelled_lines=cancelled,
            ))
        session.commit()
    return client


def test_overview_distinguishes_lines_orders_and_returns(populated):
    coverage = {"start_date": "2010-01-30", "end_date": "2010-02-02", "active_days": 2}
    response = populated.get("/api/analytics/overview")
    assert response.status_code == 200
    assert response.json() == {
        "gross_units": 165, "returned_units": 4, "net_units": 161,
        "gross_revenue": "1506.0000", "total_revenue": "1506.0000", "returned_value": "8.0000",
        "net_revenue": "1498.0000", "transaction_count": 3, "order_count": 2,
        "product_count": 3, "currency": "GBP", "coverage": coverage,
    }

    response = populated.get("/api/analytics/overview?start_date=2010-02-02&end_date=2010-02-02")
    assert response.status_code == 200
    assert response.json()["gross_units"] == 3
    assert response.json()["net_units"] == -1
    assert response.json()["order_count"] == 1
    assert response.json()["coverage"] == coverage


def test_sales_groups_months_and_filters_product_history(populated):
    response = populated.get("/api/analytics/sales?granularity=monthly&stock_code=A")
    assert response.status_code == 200
    points = response.json()["points"]
    assert [point["period"] for point in points] == ["2010-01-01", "2010-02-01"]
    assert [point["net_revenue"] for point in points] == ["300.0000", "-2.0000"]
    points = populated.get("/api/analytics/sales?end_date=2010-01-30").json()["points"]
    assert len(points) == 1
    assert points[0]["gross_units"] == 162


def test_product_rankings_and_summary_are_independent_of_page(populated):
    by_units = populated.get("/api/analytics/products?limit=1").json()
    by_revenue = populated.get("/api/analytics/products?sort=revenue&limit=1").json()
    assert by_units["items"][0]["stock_code"] == "A"
    assert by_units["items"][0]["units_per_day"] == "38.250000"
    assert by_revenue["items"][0]["stock_code"] == "B"
    assert by_revenue["items"][0]["revenue_share"] == "0.796813"
    assert by_units["total"] == by_revenue["total"] == 3
    assert by_units["concentration"] == {"top_10_revenue_share": "1.000000"}
    assert [bucket["product_count"] for bucket in by_units["distribution"]] == [1, 1, 1, 0]
    beyond_page = populated.get("/api/analytics/products?offset=9").json()
    assert beyond_page["items"] == []
    assert beyond_page["total"] == 3


def test_revenue_concentration_excludes_products_after_top_ten(populated, database):
    with Session(database) as session:
        for index in range(1, 10):
            code = f"EXTRA-{index}"
            session.add(Product(stock_code=code))
            session.add(DailyProductSales(
                product_code=code, day=date(2010, 1, 30), gross_units=1, returned_units=0,
                gross_revenue=Decimal(index * 10), returned_value=Decimal(0),
                sale_lines=1, return_lines=0, cancelled_lines=0,
            ))
        session.commit()

    response = populated.get("/api/analytics/products?sort=revenue&limit=2")
    assert response.status_code == 200
    assert response.json()["concentration"] == {"top_10_revenue_share": "0.994888"}


def test_returns_counts_cancellations_separately(populated):
    response = populated.get("/api/analytics/returns?granularity=monthly")
    assert response.status_code == 200
    assert response.json() == {
        "granularity": "monthly", "returned_units": 4, "returned_value": "8.0000",
        "return_lines": 1, "cancelled_lines": 2,
        "points": [{"period": "2010-02-01", "returned_units": 4, "returned_value": "8.0000",
                    "return_lines": 1, "cancelled_lines": 2}],
    }


@pytest.mark.parametrize("path", [
    "overview?start_date=2010-03-01&end_date=2010-02-01",
    "overview?start_date=2010-02-30",
    "overview?start_date=1262304000",
    "sales?granularity=weekly",
    "products?sort=unknown",
    "products?limit=101",
    "products?offset=-1",
])
def test_invalid_filter_returns_422(client, path):
    assert client.get(f"/api/analytics/{path}").status_code == 422


def test_empty_analytics_shapes(client):
    assert client.get("/api/analytics/overview").json()["order_count"] == 0
    assert client.get("/api/analytics/sales").json()["points"] == []
    assert client.get("/api/analytics/returns").json()["points"] == []
    products = client.get("/api/analytics/products").json()
    assert products["items"] == []
    assert products["concentration"]["top_10_revenue_share"] == "0"


def test_database_errors_do_not_disclose_connection_details():
    def session_error():
        raise OperationalError(None, None, RuntimeError("private connection detail"))

    app.dependency_overrides[get_session] = session_error
    try:
        with TestClient(app) as client:
            response = client.get("/api/analytics/overview")
    finally:
        app.dependency_overrides.pop(get_session)
    assert response.status_code == 503
    assert "private connection detail" not in response.text
