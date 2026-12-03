from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from rippleops.config import Settings
from rippleops.db import Base, get_session
from rippleops.forecast_models import ForecastRun
from rippleops.main import app
from rippleops.models import DailyProductSales, ImportRun, Product


@pytest.fixture
def engine(tmp_path, monkeypatch):
    monkeypatch.setattr("rippleops.access.get_settings",
                        lambda: Settings(allow_unauthenticated_admin=True, admin_token=None))
    db = create_engine(f"sqlite:///{tmp_path / 'forecast.sqlite'}")
    Base.metadata.create_all(db)
    return db


def test_empty_forecast_api(engine):
    def session():
        with Session(engine) as db:
            yield db
    app.dependency_overrides[get_session] = session
    try:
        with TestClient(app) as client:
            assert client.get("/api/forecast/results").json() == {"run": None, "products": []}
            assert client.get("/api/forecast/metrics").json()["overall"] == []
            assert client.get("/api/forecast/products/unknown").status_code == 404
            assert client.post("/api/forecast/run", json={}).status_code == 409
            assert client.post("/api/forecast/train", json={"limit": 0}).status_code == 422
    finally:
        app.dependency_overrides.pop(get_session)


def test_missing_winner_artifact_returns_conflict(engine, tmp_path, monkeypatch):
    from rippleops import forecast_store

    pytest.importorskip("mlforecast")
    monkeypatch.setattr(forecast_store, "ROOT", tmp_path)
    with Session(engine) as session:
        source = ImportRun(source_url="source", sha256="x" * 64, status="completed",
                           started_at=datetime.now(timezone.utc))
        session.add(source)
        session.flush()
        session.add(ForecastRun(import_run_id=source.id, status="completed", model="LightGBM",
                                started_at=datetime.now(timezone.utc),
                                details={"artifact_id": "1" * 32}))
        session.commit()

    def get_test_session():
        with Session(engine) as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_session, get_test_session)
    with TestClient(app) as client:
        result = client.post("/api/forecast/run", json={})
    assert result.status_code == 409
    assert "artifact missing" in result.json()["detail"].lower()


def test_selection_and_gap_filling(engine):
    pytest.importorskip("pandas")
    from rippleops.forecast_data import prepare

    start = date(2020, 1, 1)
    with Session(engine) as session:
        session.add_all(Product(stock_code=code) for code in ("active", "sparse", "future"))
        session.flush()
        rows = [("active", i, 3) for i in range(0, 100, 3)]
        rows += [("active", 1, 0), ("sparse", 0, 100), ("future", 120, 10000), ("future", 140, 10000)]
        session.add_all(DailyProductSales(
            product_code=code, day=start + timedelta(days=offset), gross_units=units,
            gross_revenue=units, returned_units=7, returned_value=7,
            sale_lines=int(units > 0), return_lines=1, cancelled_lines=1,
        ) for code, offset, units in rows)
        session.commit()
        panel, cutoffs, coverage = prepare(session, limit=1, windows=1)
    assert cutoffs == [start + timedelta(days=112)]
    assert panel.unique_id.unique().tolist() == ["active"]
    assert panel.y.iloc[:4].tolist() == [3, 0, 0, 3]
    assert len(panel) == 141
    assert coverage == pytest.approx(102 / 202)


def test_temporal_fit_and_model_roundtrip(tmp_path, monkeypatch):
    pd = pytest.importorskip("pandas")
    pytest.importorskip("statsforecast")
    import joblib
    from rippleops import forecast_engine as engine

    dates = pd.date_range("2020-01-01", periods=140)
    frame = pd.DataFrame({"unique_id": "sample", "ds": dates, "y": [i % 7 for i in range(140)]})
    cutoff = dates[111]
    original = engine.fit

    def safe_fit(name, train):
        assert train.ds.max() == cutoff
        return original(name, train)

    monkeypatch.setattr(engine, "MODELS", ("SeasonalNaive",))
    monkeypatch.setattr(engine, "fit", safe_fit)
    ranking, metrics, points = engine.benchmark(frame, [cutoff])
    assert ranking == ["SeasonalNaive"]
    assert metrics["overall"][0]["wape"] == 0
    assert metrics["overall"][0]["mase"] is None
    assert points.ds.min() == dates[112]
    assert len(points) == 28
    assert points.predicted.ge(0).all()
    path = tmp_path / "model.joblib"
    joblib.dump(original("SeasonalNaive", frame.iloc[:112]), path)
    pd.testing.assert_series_equal(engine.predict(engine.load_model(path), ranking[0]).predicted,
                                   points.predicted)
    assert engine.scores(points.assign(predicted=points.y + 2))["bias"] == 2


def test_ml_features_use_prior_observations():
    pd = pytest.importorskip("pandas")
    pytest.importorskip("mlforecast")
    from rippleops.forecast_engine import make_model

    frame = pd.DataFrame({"unique_id": "sample", "ds": pd.date_range("2020-01-01", periods=90), "y": range(90)})
    features = make_model("LightGBM").preprocess(frame)
    row = features.iloc[-1]
    assert [row[f"lag{lag}"] for lag in (1, 7, 14, 28)] == [88, 82, 75, 61]
    rolling = [name for name in features if "rolling_mean" in name and "window_size7" in name]
    assert len(rolling) == 1
    assert row[rolling[0]] == 85
    assert row["dayofweek"] == frame.ds.iloc[-1].dayofweek


def test_unavailable_artifact(engine, monkeypatch, tmp_path):
    from datetime import datetime, timezone
    from rippleops import forecast_store
    from rippleops.forecast_models import ForecastRun
    from rippleops.models import ImportRun

    monkeypatch.setattr(forecast_store, "ROOT", tmp_path)
    now = datetime.now(timezone.utc)
    with Session(engine) as db:
        imported = ImportRun(source_url="test", sha256="0" * 64, status="completed", started_at=now)
        db.add(imported)
        db.flush()
        db.add(ForecastRun(import_run_id=imported.id, started_at=now,
                           status="completed", model="Naive", details={"artifact_id": "0" * 32}))
        db.commit()

    def session():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_session] = session
    try:
        with TestClient(app) as client:
            response = client.post("/api/forecast/run", json={})
            assert response.status_code == 409
            assert "artifact missing" in response.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_session)


def test_demand_segmentation_and_weekly_origin_alignment():
    pd = pytest.importorskip("pandas")
    pytest.importorskip("statsforecast")
    from rippleops.forecast_engine import demand_profiles, fit, predict

    dates = pd.date_range("2020-01-01", periods=84)
    frame = pd.concat([
        pd.DataFrame({"unique_id": code, "ds": dates, "y": pattern * (84 // len(pattern))})
        for code, pattern in {
            "smooth": [2],
            "erratic": [1, 100],
            "intermittent": [0, 2],
            "lumpy": [0, 1, 0, 100],
        }.items()
    ], ignore_index=True)
    profiles = demand_profiles(frame)
    assert profiles.segment.str.lower().to_dict() == {code: code for code in frame.unique_id.unique()}
    future = predict(fit("WeeklyNaive", frame), "WeeklyNaive")
    smooth = future[future.unique_id == "smooth"]
    assert smooth.ds.iloc[0] == dates[-1] + pd.Timedelta(days=1)
    assert len(smooth) == 28
    assert smooth.predicted.sum() == pytest.approx(56)


def test_residual_intervals_only_use_prior_folds(monkeypatch):
    pd = pytest.importorskip("pandas")
    pytest.importorskip("statsforecast")
    from rippleops import forecast_engine as engine

    dates = pd.date_range("2020-01-01", periods=140)
    frame = pd.DataFrame({"unique_id": "sample", "ds": dates, "y": [i % 7 for i in range(140)]})
    monkeypatch.setattr(engine, "MODELS", ("Naive",))
    _, metrics, points = engine.benchmark(frame, [dates[83], dates[111]])
    first, second = [group for _, group in points.groupby("cutoff")]
    assert first.lower.isna().all()
    assert second.lower.notna().all() and second.upper.notna().all()
    assert (second.lower >= 0).all()
    assert metrics["intervals"][0]["predictions"] == 28
    assert metrics["weekly"][0]["predictions"] == 8
    assert metrics["policy"]["predictions"] == 28
    changed = frame.copy()
    changed.loc[changed.ds > dates[111], "y"] = 999
    _, _, changed_points = engine.benchmark(changed, [dates[83], dates[111]])
    pd.testing.assert_frame_equal(points[["lower", "upper"]], changed_points[["lower", "upper"]])
