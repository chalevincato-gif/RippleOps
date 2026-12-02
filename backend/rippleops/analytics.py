from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from rippleops import analytics_queries
from rippleops.analytics_schemas import (
    DateRange,
    Overview,
    PeriodFilter,
    ProductFilter,
    ProductPage,
    ReturnAnalysis,
    SalesFilter,
    SalesHistory,
)
from rippleops.db import get_session


router = APIRouter(prefix="/api/analytics", tags=["analytics"])
DatabaseSession = Annotated[Session, Depends(get_session)]


@router.get("/overview")
def overview(filters: Annotated[DateRange, Query()], session: DatabaseSession) -> Overview:
    """Get headline gross, return and net sales, orders and product totals."""
    return analytics_queries.overview(session, filters)


@router.get("/sales")
def sales(filters: Annotated[SalesFilter, Query()], session: DatabaseSession) -> SalesHistory:
    """Get chronological daily or monthly sales, optionally for a single product."""
    return analytics_queries.sales(session, filters)


@router.get("/products")
def products(filters: Annotated[ProductFilter, Query()], session: DatabaseSession) -> ProductPage:
    """Get ranked products and revenue concentration and distribution for the date range."""
    return analytics_queries.products(session, filters)


@router.get("/returns")
def returns(filters: Annotated[PeriodFilter, Query()], session: DatabaseSession) -> ReturnAnalysis:
    """Get negative-quantity sales adjustments and cancellation counts by period."""
    return analytics_queries.returns(session, filters)
