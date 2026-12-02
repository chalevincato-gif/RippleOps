from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import case, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from rippleops.models import DailyProductSales, ImportRun, Product, SalesTransaction
from rippleops.retail import SOURCE_URL, dataset_digest, prepare_import


class DatasetConflict(Exception):
    pass


def latest_run(session: Session, *, completed: bool = False) -> ImportRun | None:
    query = select(ImportRun).order_by(ImportRun.id.desc()).limit(1)
    if completed:
        query = query.where(ImportRun.status == "completed")
    return session.scalar(query)


def _store_batch(session: Session, records: list[dict]) -> None:
    products = {}
    for record in records:
        code = record["stock_code"]
        if code and not products.get(code):
            products[code] = record["description"]
    if products:
        upsert = (sqlite_insert if session.bind.dialect.name == "sqlite" else pg_insert)(Product)
        upsert = upsert.on_conflict_do_update(
            index_elements=[Product.stock_code],
            set_={"description": upsert.excluded.description},
            where=Product.description.is_(None),
        )
        session.connection().execute(upsert, [
            {"stock_code": code, "description": description}
            for code, description in products.items()
        ])


def _materialize_daily_sales(session: Session, run_id: int) -> None:
    line = SalesTransaction
    day = func.date(line.invoice_date)
    sale = line.kind == "sale"
    returned = line.kind.in_(("return", "cancelled")) & (line.quantity < 0)
    cancelled = line.kind == "cancelled"
    value = line.quantity * line.unit_price
    grouped = select(
        line.product_code, day,
        func.sum(case((sale, line.quantity), else_=0)),
        func.sum(case((returned, -line.quantity), else_=0)),
        func.sum(case((sale, value), else_=0)),
        func.sum(case((returned, -value), else_=0)),
        func.sum(case((sale, 1), else_=0)),
        func.sum(case((returned, 1), else_=0)),
        func.sum(case((cancelled, 1), else_=0)),
    ).where(
        line.import_run_id == run_id, line.is_duplicate.is_(False),
        line.product_code.is_not(None), line.invoice_date.is_not(None),
        line.kind.in_(("sale", "return", "cancelled")),
    ).group_by(line.product_code, day)
    session.execute(insert(DailyProductSales.__table__).from_select(
        ["product_code", "day", "gross_units", "returned_units", "gross_revenue",
         "returned_value", "sale_lines", "return_lines", "cancelled_lines"], grouped,
    ))


def import_workbook(session: Session, path: Path) -> tuple[ImportRun, bool]:
    started = datetime.now(timezone.utc)
    digest = dataset_digest(path)
    run_fields = dict(source_url=SOURCE_URL, sha256=digest, started_at=started)
    run_id = None
    try:
        with session.begin():
            claim = (sqlite_insert if session.bind.dialect.name == "sqlite" else pg_insert)(ImportRun)
            run_id = session.scalar(
                claim.values(**run_fields, status="running")
                .on_conflict_do_nothing().returning(ImportRun.id)
            )
            if run_id is None:
                previous = latest_run(session, completed=True)
                if previous is None or previous.sha256 != digest:
                    raise DatasetConflict("A different workbook is already loaded for this source.")
                return previous, False

            def consume_batch(records: list[dict]) -> None:
                _store_batch(session, records)
                session.connection().execute(insert(SalesTransaction.__table__), [
                    {
                        **{key: value for key, value in record.items() if key != "stock_code"},
                        "product_code": record["stock_code"],
                        "import_run_id": run_id,
                    }
                    for record in records
                ])

            quality = prepare_import(path, consume_batch)
            if dataset_digest(path) != digest:
                raise DatasetConflict("The workbook changed during import. Retry with a stable copy.")
            _materialize_daily_sales(session, run_id)
            session.execute(update(ImportRun).where(ImportRun.id == run_id).values(
                status="completed", finished_at=datetime.now(timezone.utc), quality=quality,
            ))
    except Exception as error:
        # A failure is recorded after the transaction rolls back all analytical data.
        if not isinstance(error, DatasetConflict) or run_id is not None:
            try:
                with session.begin():
                    session.add(ImportRun(
                        **run_fields, status="failed", finished_at=datetime.now(timezone.utc),
                        error="Workbook import failed.",
                    ))
            except Exception as log_error:
                error.add_note(f"Could not record the failed import ({type(log_error).__name__}).")
        raise
    return session.get(ImportRun, run_id), True
