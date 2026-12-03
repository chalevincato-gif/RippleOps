from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from rippleops.config import get_settings
from rippleops.db import get_session

router = APIRouter(prefix="/api")


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["rippleops"] = "rippleops"


@router.get("/health")
def health() -> HealthResponse:
    return HealthResponse()


@lru_cache
def migration_heads() -> frozenset[str]:
    return frozenset(ScriptDirectory(str(Path(__file__).resolve().parents[1] / "migrations")).get_heads())


@router.get("/ready")
def readiness(session: Annotated[Session, Depends(get_session)]) -> HealthResponse:
    current = frozenset(MigrationContext.configure(session.connection()).get_current_heads())
    if not current or current != migration_heads():
        raise HTTPException(503, "Database schema is not ready. Apply the Alembic migrations.")
    return HealthResponse()


class Capabilities(BaseModel):
    mode: Literal["development", "demo"]
    administrative_actions: bool
    admin_token_required: bool


@router.get("/capabilities")
def capabilities() -> Capabilities:
    settings = get_settings()
    enabled = settings.mode == "development"
    return Capabilities(
        mode=settings.mode,
        administrative_actions=enabled and (settings.admin_token is not None or settings.allow_unauthenticated_admin),
        admin_token_required=enabled and settings.admin_token is not None,
    )
