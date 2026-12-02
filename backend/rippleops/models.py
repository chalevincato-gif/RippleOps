from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from rippleops.db import Base


class ImportRun(Base):
    __tablename__ = "import_runs"
    __table_args__ = (
        CheckConstraint("status IN ('running', 'completed', 'failed')", name="ck_import_status"),
        Index(
            "uq_import_current", "source_url", unique=True,
            postgresql_where=text("status IN ('running', 'completed')"),
            sqlite_where=text("status IN ('running', 'completed')"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source_url: Mapped[str] = mapped_column(String(255))
    sha256: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    quality: Mapped[dict | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(Text)


class Product(Base):
    __tablename__ = "products"

    stock_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    description: Mapped[str | None] = mapped_column(Text)


class SalesTransaction(Base):
    __tablename__ = "sales_transactions"
    __table_args__ = (
        UniqueConstraint("import_run_id", "sheet", "row_number", name="uq_transaction_source_row"),
        CheckConstraint("kind IN ('sale', 'return', 'cancelled', 'invalid')", name="ck_transaction_kind"),
        Index("ix_transaction_date_invoice", "invoice_date", "invoice"),
        Index("ix_transaction_product_date", "product_code", "invoice_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    import_run_id: Mapped[int] = mapped_column(ForeignKey("import_runs.id"))
    sheet: Mapped[str] = mapped_column(String(64))
    row_number: Mapped[int] = mapped_column(Integer)
    invoice: Mapped[str | None] = mapped_column(Text)
    product_code: Mapped[str | None] = mapped_column(ForeignKey("products.stock_code"))
    description: Mapped[str | None] = mapped_column(Text)
    invoice_date: Mapped[datetime | None] = mapped_column(DateTime)
    quantity: Mapped[int | None] = mapped_column(Integer)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 4))
    kind: Mapped[str] = mapped_column(String(16))
    is_duplicate: Mapped[bool] = mapped_column(Boolean)
    issues: Mapped[list[str]] = mapped_column(JSON)


class DailyProductSales(Base):
    __tablename__ = "daily_product_sales"
    __table_args__ = (Index("ix_daily_product_sales_day", "day"),)

    product_code: Mapped[str] = mapped_column(ForeignKey("products.stock_code"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    gross_units: Mapped[int] = mapped_column(BigInteger)
    returned_units: Mapped[int] = mapped_column(BigInteger)
    gross_revenue: Mapped[Decimal] = mapped_column(Numeric(24, 4))
    returned_value: Mapped[Decimal] = mapped_column(Numeric(24, 4))
    sale_lines: Mapped[int] = mapped_column(Integer)
    return_lines: Mapped[int] = mapped_column(Integer)
    cancelled_lines: Mapped[int] = mapped_column(Integer)
