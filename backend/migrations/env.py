from alembic import context
from sqlalchemy.engine import make_url

from rippleops.config import get_settings
from rippleops.db import Base, get_engine
from rippleops import models  # noqa: F401
from rippleops import forecast_models  # noqa: F401


if context.is_offline_mode():
    url = get_settings().database_url
    if not url:
        raise RuntimeError("Set RIPPLEOPS_DATABASE_URL to generate migration SQL.")
    context.configure(url=make_url(url), target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    with get_engine().connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()
