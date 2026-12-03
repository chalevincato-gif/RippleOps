from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from rippleops.db import Base


class ForecastRun(Base):
    __tablename__ = "forecast_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    import_run_id: Mapped[int] = mapped_column(ForeignKey("import_runs.id"))
    status: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    model: Mapped[str | None] = mapped_column(String(32))
    error: Mapped[str | None] = mapped_column(String(255))
    details: Mapped[dict] = mapped_column(JSON)


class ForecastMetrics(Base):
    __tablename__ = "forecast_metrics"

    run_id: Mapped[int] = mapped_column(ForeignKey("forecast_runs.id"), primary_key=True)
    report: Mapped[dict] = mapped_column(JSON)


class ForecastPrediction(Base):
    __tablename__ = "forecast_predictions"

    run_id: Mapped[int] = mapped_column(ForeignKey("forecast_runs.id"), primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.stock_code"), primary_key=True)
    series: Mapped[dict] = mapped_column(JSON)
