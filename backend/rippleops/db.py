from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase

from rippleops.config import get_settings


class Base(DeclarativeBase):
    pass


@lru_cache
def get_engine() -> Engine:
    url = get_settings().database_url
    if not url:
        raise RuntimeError("Set RIPPLEOPS_DATABASE_URL to connect to PostgreSQL.")
    return create_engine(url, pool_pre_ping=True)
