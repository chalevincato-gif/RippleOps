from collections.abc import Mapping
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import Date, cast, distinct, func, select, true, type_coerce
from sqlalchemy.orm import Session

from rippleops.analytics_schemas import (
    DateRange,
    Granularity,
    Overview,
    PeriodFilter,
    ProductDistributionBucket,
    ProductFilter,
    ProductMetrics,
    ProductPage,
    ReturnAnalysis,
    ReturnMetrics,
    ReturnPoint,
    RevenueConcentration,
    SalesCoverage,
    SalesFilter,
    SalesHistory,
    SalesMetrics,
    SalesPoint,
)
from rippleops.models import DailyProductSales as Daily
from rippleops.models import Product, SalesTransaction


def _day_filter(window: DateRange):
    predicates = []
    if window.start_date:
        predicates.append(Daily.day >= window.start_date)
    if window.end_date:
        predicates.append(Daily.day <= window.end_date)
    return predicates


def _metric_sums(model):
    return tuple(
        func.coalesce(func.sum(getattr(model, name)), 0).label(name)
        for name in ("gross_units", "returned_units", "gross_revenue", "returned_value")
    )


def _sales_metrics(row: Mapping) -> SalesMetrics:
    return SalesMetrics(
        gross_units=row["gross_units"],
        returned_units=row["returned_units"],
        net_units=row["gross_units"] - row["returned_units"],
        gross_revenue=row["gross_revenue"],
        returned_value=row["returned_value"],
        net_revenue=row["gross_revenue"] - row["returned_value"],
    )


def overview(session: Session, window: DateRange) -> Overview:
    transaction = SalesTransaction
    order_count = select(func.count(distinct(transaction.invoice))).where(
        transaction.kind == "sale", transaction.is_duplicate.is_(False)
    )
    if window.start_date:
        order_count = order_count.where(
            transaction.invoice_date >= datetime.combine(window.start_date, time.min)
        )
    if window.end_date:
        order_count = order_count.where(
            transaction.invoice_date <= datetime.combine(window.end_date, time.max)
        )

    row = session.execute(
        select(
            *_metric_sums(Daily),
            func.coalesce(func.sum(Daily.sale_lines), 0).label("transaction_count"),
            func.count(distinct(Daily.product_code)).label("product_count"),
            order_count.scalar_subquery().label("order_count"),
        ).where(*_day_filter(window))
    ).mappings().one()
    first, last, active_days = session.execute(
        select(func.min(Daily.day), func.max(Daily.day), func.count(distinct(Daily.day)))
    ).one()
    return Overview(
        **_sales_metrics(row).model_dump(),
        total_revenue=row["gross_revenue"],
        order_count=row["order_count"],
        transaction_count=row["transaction_count"],
        product_count=row["product_count"],
        coverage=SalesCoverage(start_date=first, end_date=last, active_days=active_days) if active_days else None,
    )


def _period_column(session: Session, granularity: Granularity):
    sqlite = session.get_bind().dialect.name == "sqlite"
    if granularity == "daily":
        # Group ISO dates without encouraging a non-covering day-index scan of the full table.
        day = type_coerce(func.substr(Daily.day, 1, 10), Date) if sqlite else Daily.day
        return day.label("period")
    if sqlite:
        return func.substr(Daily.day, 1, 7).label("period")
    return cast(func.date_trunc("month", Daily.day), Date).label("period")


def _period_date(row: Mapping) -> date:
    period = row["period"]
    return date.fromisoformat(period + "-01") if isinstance(period, str) else period


def sales(session: Session, filters: SalesFilter) -> SalesHistory:
    period = _period_column(session, filters.granularity)
    statement = select(period, *_metric_sums(Daily)).where(*_day_filter(filters))
    if filters.stock_code is not None:
        statement = statement.where(Daily.product_code == filters.stock_code)
    rows = session.execute(statement.group_by(period).order_by(period)).mappings()
    return SalesHistory(
        granularity=filters.granularity,
        points=[SalesPoint(period=_period_date(row), **_sales_metrics(row).model_dump()) for row in rows],
    )


def _ratio(numerator: Decimal | int, denominator: Decimal | int) -> Decimal:
    if denominator == 0:
        return Decimal(0)
    return (Decimal(numerator) / denominator).quantize(Decimal("0.000001"))


def _covered_days(first: date | None, last: date | None, window: DateRange) -> int:
    if first is None or last is None:
        return 0
    start = max(first, window.start_date) if window.start_date else first
    end = min(last, window.end_date) if window.end_date else last
    return max(0, (end - start).days + 1)


def products(session: Session, filters: ProductFilter) -> ProductPage:
    grouped = (
        select(Daily.product_code, *_metric_sums(Daily))
        .where(*_day_filter(filters))
        .group_by(Daily.product_code)
        .cte("filtered_products")
    )
    columns = grouped.c
    top = select(columns.gross_revenue).order_by(columns.gross_revenue.desc()).limit(10).subquery()
    rank_by = columns.gross_units if filters.sort == "units" else columns.gross_revenue
    page = (
        select(grouped, Product.description, rank_by.label("rank_by"))
        .join(Product, Product.stock_code == columns.product_code)
        .order_by(rank_by.desc(), columns.product_code)
        .offset(filters.offset)
        .limit(filters.limit)
        .subquery()
    )
    buckets = (
        ("0", columns.gross_units == 0),
        ("1–99", columns.gross_units.between(1, 99)),
        ("100–999", columns.gross_units.between(100, 999)),
        ("1,000+", columns.gross_units >= 1_000),
    )
    summary = select(
        func.count().label("total"),
        func.coalesce(func.sum(columns.gross_revenue), 0).label("total_revenue"),
        select(func.coalesce(func.sum(top.c.gross_revenue), 0)).scalar_subquery().label("top_revenue"),
        *(func.count().filter(predicate).label(f"bucket_{index}") for index, (_, predicate) in enumerate(buckets)),
    ).select_from(grouped).subquery()
    coverage = select(func.min(Daily.day).label("first"), func.max(Daily.day).label("last")).subquery()
    rows = session.execute(
        select(page, summary, coverage)
        .select_from(summary.join(coverage, true()).outerjoin(page, true()))
        .order_by(page.c.rank_by.desc(), page.c.product_code)
    ).mappings().all()
    stats = rows[0]
    covered_days = _covered_days(stats["first"], stats["last"], filters)
    gross_revenue = stats["total_revenue"]
    items = [
        ProductMetrics(
            **_sales_metrics(row).model_dump(),
            stock_code=row["product_code"],
            description=row["description"],
            units_per_day=_ratio(row["gross_units"], covered_days),
            revenue_share=_ratio(row["gross_revenue"], gross_revenue),
        )
        for row in rows if row["product_code"] is not None
    ]

    distribution = [
        ProductDistributionBucket(label=label, product_count=stats[f"bucket_{index}"])
        for index, (label, _) in enumerate(buckets)
    ]
    return ProductPage(
        items=items,
        total=stats["total"],
        limit=filters.limit,
        offset=filters.offset,
        concentration=RevenueConcentration(top_10_revenue_share=_ratio(stats["top_revenue"], gross_revenue)),
        distribution=distribution,
    )


def returns(session: Session, filters: PeriodFilter) -> ReturnAnalysis:
    period = _period_column(session, filters.granularity)
    fields = ("returned_units", "returned_value", "return_lines", "cancelled_lines")
    rows = session.execute(
        select(period, *(func.sum(getattr(Daily, name)).label(name) for name in fields))
        .where(*_day_filter(filters), (Daily.return_lines > 0) | (Daily.cancelled_lines > 0))
        .group_by(period)
        .order_by(period)
    ).mappings()
    points = [ReturnPoint(period=_period_date(row), **{name: row[name] for name in fields}) for row in rows]
    totals = ReturnMetrics(**{name: sum(getattr(point, name) for point in points) for name in fields})
    return ReturnAnalysis(**totals.model_dump(), granularity=filters.granularity, points=points)
