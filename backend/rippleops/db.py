from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session

from rippleops.config import get_settings


class Base(DeclarativeBase):
    pass


class DatabaseNotConfigured(RuntimeError):
    pass


@lru_cache
def get_engine() -> Engine:
    settings = get_settings()
    url = settings.database_url
    if not url:
        raise DatabaseNotConfigured("Set RIPPLEOPS_DATABASE_URL to connect to a database. "
                                    "For prepared SQLite data, use backend/run_local_demo.py.")
    postgres = make_url(url).get_backend_name() == "postgresql"
    connect_args = {"connect_timeout": settings.database_connect_timeout} if postgres else {}
    return create_engine(url, pool_pre_ping=True, pool_timeout=5, connect_args=connect_args,
                         hide_parameters=True)


def get_session() -> Iterator[Session]:
    with Session(get_engine()) as session:
        if session.get_bind().dialect.name == "postgresql":
            timeout = get_settings().database_statement_timeout_ms

            @event.listens_for(session, "after_begin")
            def set_timeout(session, transaction, connection):
                connection.exec_driver_sql(f"SET LOCAL statement_timeout = {timeout:d}")

        yield session
