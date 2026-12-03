import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from rippleops import access, api
from rippleops.config import Settings
from rippleops.db import get_session
from rippleops.main import app


@pytest.mark.parametrize(
    "mode, configured, received, status",
    [
        ("demo", "operator-token", "operator-token", 403),
        ("development", "", "", 403),
        ("development", "operator-token", "wrong", 401),
        ("development", "operator-token", "operator-token", 422),
    ],
)
def test_administrative_access(monkeypatch, mode, configured, received, status):
    settings = Settings(mode=mode, admin_token=configured, allow_unauthenticated_admin=False)
    monkeypatch.setattr(access, "get_settings", lambda: settings)
    monkeypatch.setattr(api, "get_settings", lambda: settings)
    monkeypatch.setitem(app.dependency_overrides, get_session, lambda: None)
    with TestClient(app) as client:
        caps = client.get("/api/capabilities").json()
        assert caps["mode"] == mode
        allowed = mode == "development" and bool(configured)
        assert caps["administrative_actions"] is allowed
        assert caps["admin_token_required"] is allowed
        for route, payload in (("/data/import", {"extra": "keep-private"}),
                               ("/forecast/train", {"limit": 0}), ("/forecast/run", {"run_id": 0})):
            response = client.post("/api" + route, json=payload,
                                   headers={"Authorization": f"Bearer {received}"} if received else {})
            assert response.status_code == status
            assert "keep-private" not in response.text


def test_readiness_checks_migration_head(monkeypatch, tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'ready.sqlite'}")

    def session():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_session, session)
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/ready").status_code == 503
        with engine.begin() as connection:
            connection.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)"))
            connection.execute(text("INSERT INTO alembic_version VALUES ('0001')"))
        assert client.get("/api/ready").status_code == 503
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM alembic_version"))
            for head in api.migration_heads():
                connection.execute(text("INSERT INTO alembic_version VALUES (:head)"), {"head": head})
        assert client.get("/api/ready").json() == {"status": "ok", "service": "rippleops"}
    engine.dispose()


@pytest.mark.parametrize("origin", ["*", "https://example.com/path", "https://user@example.com"])
def test_cors_rejects_unsafe_origins(origin):
    with pytest.raises(ValidationError):
        Settings(cors_origins=[origin])


def test_api_does_not_allow_arbitrary_cross_origin_access():
    with TestClient(app) as client:
        response = client.options("/api/forecast/train", headers={
            "Origin": "https://arbitrary-origin.invalid", "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization",
        })
        assert "access-control-allow-origin" not in response.headers
