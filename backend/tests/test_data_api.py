from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from rippleops import data_api
from rippleops.config import Settings
from rippleops.db import Base, get_session
from rippleops.main import app
from rippleops.models import DailyProductSales, Product, SalesTransaction


@pytest.fixture
def dataset(tmp_path, monkeypatch):
    monkeypatch.setattr("rippleops.access.get_settings",
                        lambda: Settings(allow_unauthenticated_admin=True, admin_token=None))
    path = tmp_path / "online_retail_II.xlsx"
    monkeypatch.setattr(data_api, "SOURCE_PATH", path)
    engine = create_engine(f"sqlite:///{tmp_path / 'test.sqlite'}")

    @event.listens_for(engine, "connect")
    def enforce_foreign_keys(connection, record):
        connection.execute("PRAGMA foreign_keys = ON")

    Base.metadata.create_all(engine)

    def session_override():
        with Session(engine) as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_session, session_override)
    with TestClient(app) as client:
        yield client, engine, path
    engine.dispose()


def write_workbook(path):
    workbook = Workbook()
    first = workbook.active
    first.title = "Year 2009-2010"
    second = workbook.create_sheet("Year 2010-2011")
    for sheet in (first, second):
        sheet.append(("Invoice", "StockCode", "Description", "Quantity",
                      "InvoiceDate", "Price", "Customer ID", "Country"))
    sale = ("500001", "A123", "Paper", 3, datetime(2010, 11, 30), 2.5, 42, "UK")
    first.append(sale)
    second.append(sale)
    second.append(("C500002", "A123", "Paper", -1, datetime(2010, 12, 1), 2.5, 42, "UK"))
    workbook.save(path)


def test_import_overview_and_repeated_import(dataset):
    client, engine, path = dataset
    assert client.get("/api/data/status").json()["latest_run"] is None
    assert client.get("/api/data/quality").json() == {"run_id": None, "report": None}
    assert client.post("/api/data/import", json={"path": "../private.xlsx"}).status_code == 422
    assert client.post("/api/data/import").status_code == 404

    write_workbook(path)
    first = client.post("/api/data/import")
    assert first.status_code == 201, first.text
    report = first.json()["report"]
    assert report["total_rows"] == 3
    assert report["duplicate_rows"] == 1
    second = client.post("/api/data/import", json={})
    assert second.status_code == 200
    assert second.json()["run"]["id"] == first.json()["run"]["id"]
    assert client.get("/api/data/quality").json()["report"] == report
    assert client.get("/api/data/status").json()["latest_run"]["status"] == "completed"

    overview = client.get("/api/analytics/overview").json()
    assert overview["gross_units"] == 3
    assert overview["returned_units"] == 1
    assert float(overview["net_revenue"]) == 5
    assert overview["order_count"] == 1
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(SalesTransaction)) == 3
        assert session.get(Product, "A123").description == "Paper"
        assert session.scalar(select(func.count()).select_from(DailyProductSales)) == 2
        session.delete(session.get(Product, "A123"))
        with pytest.raises(IntegrityError):
            session.commit()


def test_corrupt_workbook_records_failure_and_can_retry(dataset):
    client, _, path = dataset
    path.write_bytes(b"not a workbook")
    response = client.post("/api/data/import")
    assert response.status_code == 422, response.text
    assert client.get("/api/data/status").json()["latest_run"]["status"] == "failed"
    assert client.get("/api/data/quality").json()["report"] is None

    write_workbook(path)
    assert client.post("/api/data/import").status_code == 201
    path.write_bytes(b"a different workbook")
    assert client.post("/api/data/import").status_code == 409
    assert client.get("/api/data/status").json()["latest_run"]["status"] == "completed"
