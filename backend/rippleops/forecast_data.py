from datetime import timedelta

import pandas as pd
from sqlalchemy import func, select

from rippleops.models import DailyProductSales as Daily

HORIZON = 28
MIN_HISTORY = 84
MIN_ACTIVE_DAYS = 14


class ForecastError(Exception):
    pass


def prepare(session, limit, windows):
    end = session.scalar(select(func.max(Daily.day)))
    if end is None:
        raise ForecastError("Import sales data before training.")
    cutoffs = [end - timedelta(days=HORIZON * i) for i in range(windows, 0, -1)]
    cutoff = cutoffs[0]
    eligible = (
        select(Daily.product_code, func.min(Daily.day), func.sum(Daily.gross_revenue))
        .where(Daily.day <= cutoff, Daily.gross_units > 0)
        .group_by(Daily.product_code)
        .having(func.min(Daily.day) <= cutoff - timedelta(days=MIN_HISTORY - 1),
                func.count() >= MIN_ACTIVE_DAYS)
        .order_by(func.sum(Daily.gross_units).desc(), Daily.product_code)
        .limit(limit)
    )
    selected = session.execute(eligible).all()
    if not selected:
        raise ForecastError("No products meet the history and active-day requirements before validation.")
    codes = [row[0] for row in selected]
    revenue = session.scalar(select(func.sum(Daily.gross_revenue)).where(Daily.day <= cutoff))
    coverage = float(sum(row[2] for row in selected) / revenue) if revenue else None
    rows = session.execute(
        select(Daily.product_code, Daily.day, Daily.gross_units)
        .where(Daily.product_code.in_(codes), Daily.gross_units > 0, Daily.day <= end)
    ).all()
    sparse = pd.DataFrame(rows, columns=["unique_id", "ds", "y"])
    sparse["ds"] = pd.to_datetime(sparse["ds"])
    frames = []
    starts = {code: first for code, first, _ in selected}
    for code, group in sparse.groupby("unique_id"):
        days = pd.date_range(starts[code], end)
        values = group.set_index("ds")["y"].reindex(days, fill_value=0)
        frames.append(pd.DataFrame({"unique_id": code, "ds": days, "y": values.to_numpy("float32")}))
    return pd.concat(frames, ignore_index=True), cutoffs, coverage
