from datetime import date
from decimal import Decimal
from re import fullmatch
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, Field, ValidationInfo, field_validator


Granularity = Literal["daily", "monthly"]


def _calendar_date(value: object) -> object:
    if isinstance(value, str) and not fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("Use a YYYY-MM-DD calendar date")
    return value


CalendarDate = Annotated[date, BeforeValidator(_calendar_date)]


class DateRange(BaseModel):
    start_date: CalendarDate | None = Field(default=None, description="Inclusive first invoice date")
    end_date: CalendarDate | None = Field(default=None, description="Inclusive last invoice date")

    @field_validator("end_date")
    @classmethod
    def check_date_range(cls, end_date: date | None, info: ValidationInfo) -> date | None:
        start_date = info.data.get("start_date")
        if start_date and end_date and end_date < start_date:
            raise ValueError("end_date must be on or after start_date")
        return end_date


class PeriodFilter(DateRange):
    granularity: Granularity = "daily"


class SalesFilter(PeriodFilter):
    stock_code: str | None = Field(default=None, min_length=1, max_length=64)


class ProductFilter(DateRange):
    sort: Literal["units", "revenue"] = "units"
    limit: int = Field(default=20, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=2_147_483_647)


class SalesMetrics(BaseModel):
    gross_units: int
    returned_units: int
    net_units: int
    gross_revenue: Decimal
    returned_value: Decimal
    net_revenue: Decimal


class SalesCoverage(BaseModel):
    start_date: date
    end_date: date
    active_days: int


class Overview(SalesMetrics):
    total_revenue: Decimal = Field(description="Gross revenue before returns")
    transaction_count: int = Field(description="Number of qualifying sale lines")
    order_count: int = Field(description="Number of distinct invoices with qualifying sale lines")
    product_count: int = Field(description="Distinct products with qualifying activity")
    currency: Literal["GBP"] = "GBP"
    coverage: SalesCoverage | None = Field(description="Available sales history before date filtering")


class SalesPoint(SalesMetrics):
    period: date


class SalesHistory(BaseModel):
    granularity: Granularity
    points: list[SalesPoint]


class ProductMetrics(SalesMetrics):
    stock_code: str
    description: str | None
    units_per_day: Decimal = Field(description="Gross units per covered calendar day")
    revenue_share: Decimal = Field(description="Fraction of window gross revenue")


class RevenueConcentration(BaseModel):
    top_10_revenue_share: Decimal = Field(description="Fraction of gross revenue from up to ten products")


class ProductDistributionBucket(BaseModel):
    label: str
    product_count: int


class ProductPage(BaseModel):
    items: list[ProductMetrics]
    total: int
    limit: int
    offset: int
    concentration: RevenueConcentration
    distribution: list[ProductDistributionBucket]


class ReturnMetrics(BaseModel):
    returned_units: int
    returned_value: Decimal
    return_lines: int = Field(description="Qualifying negative-quantity lines, including cancellations")
    cancelled_lines: int = Field(description="Qualifying cancellation lines, including positive quantities")


class ReturnPoint(ReturnMetrics):
    period: date


class ReturnAnalysis(ReturnMetrics):
    granularity: Granularity
    points: list[ReturnPoint]
