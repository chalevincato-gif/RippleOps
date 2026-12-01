import asyncio
from pathlib import Path

import httpx
import pytest

from rippleops.config import get_settings
from rippleops.db import get_engine
from rippleops.main import app


def test_health() -> None:
    async def request_health() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            return await client.get("/api/health")

    response = asyncio.run(request_health())

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "rippleops"}


def test_database_requires_configuration(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("RIPPLEOPS_DATABASE_URL", raising=False)
    get_settings.cache_clear()
    try:
        with pytest.raises(RuntimeError, match="RIPPLEOPS_DATABASE_URL"):
            get_engine()
    finally:
        get_settings.cache_clear()
