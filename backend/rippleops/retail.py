"""Acquisition and normalization of the UCI Online Retail II workbook."""

from collections import Counter
from collections.abc import Callable
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from hashlib import blake2b, file_digest
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from urllib.error import URLError
from urllib.request import urlopen
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException


SOURCE_URL = "https://archive.ics.uci.edu/dataset/502/online+retail+ii"
DOWNLOAD_URL = "https://archive.ics.uci.edu/static/public/502/online%2Bretail%2Bii.zip"
ATTRIBUTION = "Daqing Chen, UCI Machine Learning Repository, Online Retail II (10.24432/C5CG6D)"
LICENSE = "CC BY 4.0"
FILENAME = "online_retail_II.xlsx"
SOURCE_PATH = Path(__file__).resolve().parents[2] / "data" / "raw" / FILENAME
SHEETS = ("Year 2009-2010", "Year 2010-2011")
HEADERS = ("Invoice", "StockCode", "Description", "Quantity",
           "InvoiceDate", "Price", "Customer ID", "Country")
FIELDS = ("invoice", "stock_code", "description", "quantity",
          "invoice_date", "unit_price", "customer_id", "country")
BATCH_SIZE = 2000


class DatasetError(Exception):
    """A user-facing workbook or acquisition failure."""


def download_dataset() -> Path:
    if SOURCE_PATH.is_file():
        return SOURCE_PATH
    try:
        SOURCE_PATH.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=SOURCE_PATH.parent) as staging:
            archive_path = Path(staging) / "source.zip"
            with urlopen(DOWNLOAD_URL, timeout=90) as response, archive_path.open("wb") as archive:
                copyfileobj(response, archive)
            candidate = Path(staging) / FILENAME
            with ZipFile(archive_path) as archive, archive.open(FILENAME) as source, candidate.open("wb") as workbook:
                copyfileobj(source, workbook)
            # Publish the extracted bytes only after reading and checksum verification.
            if not SOURCE_PATH.exists():
                candidate.replace(SOURCE_PATH)
    except (URLError, OSError, BadZipFile, KeyError) as error:
        raise DatasetError("Could not download the UCI workbook. Check the connection and retry.") from error
    return SOURCE_PATH


def dataset_digest(path: Path) -> str:
    try:
        with path.open("rb") as source:
            return file_digest(source, "sha256").hexdigest()
    except FileNotFoundError:
        raise
    except OSError as error:
        raise DatasetError("Could not read the workbook.") from error


def _text(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).strip() or None


def _parse_date(value: object) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo is None else None
    if isinstance(value, date):
        return datetime.combine(value, time.min)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.strip())
            return parsed if parsed.tzinfo is None else None
        except ValueError:
            pass
    return None


def _number(value: object) -> Decimal | None:
    try:
        number = Decimal(str(value))
        return number if number.is_finite() else None
    except InvalidOperation:
        return None


def _normalize(raw: tuple, sheet: str, row_number: int) -> dict:
    invoice, stock_code, description, quantity, invoice_date, unit_price, _, _ = raw
    invoice = (_text(invoice) or "").upper() or None
    stock_code = (_text(stock_code) or "").upper() or None
    local_date = _parse_date(invoice_date)
    units = _number(quantity)
    price = _number(unit_price)
    issues = [f"missing_{name}" for name, value in zip(FIELDS, raw) if _text(value) is None]
    cancelled = bool(invoice and invoice.startswith("C"))
    if cancelled:
        issues.append("cancellation_invoice")
    if units is not None and units < 0:
        issues.append("negative_quantity")
    if stock_code and len(stock_code) > 64:
        issues.append("invalid_stock_code")
        stock_code = None
    if local_date is None and invoice_date is not None:
        issues.append("invalid_invoice_date")
    if units is None or not (-2_147_483_647 <= units <= 2_147_483_647) or units != units.to_integral_value() or units == 0:
        if _text(quantity) is not None:
            issues.append("invalid_quantity")
        units = None
    price_valid = price is not None and Decimal(0) <= price < Decimal("1e14")
    if price_valid and price != price.quantize(Decimal("0.0001")):
        price_valid = False
    if not price_valid and _text(unit_price) is not None:
        issues.append("invalid_unit_price")
    if price == 0:
        issues.append("zero_unit_price")

    if not (invoice and stock_code and local_date and units is not None and price_valid):
        kind = "invalid"
    elif cancelled:
        kind = "cancelled"
    else:
        kind = "sale" if units > 0 else "return"
    return {
        "sheet": sheet, "row_number": row_number, "invoice": invoice, "stock_code": stock_code,
        "description": _text(description), "invoice_date": local_date,
        "quantity": int(units) if units is not None else None,
        "unit_price": price if price_valid else None, "kind": kind, "issues": issues,
    }


def prepare_import(path: Path, consume_batch: Callable[[list[dict]], None]) -> dict:
    try:
        workbook = load_workbook(path, read_only=True, data_only=True)
    except FileNotFoundError:
        raise
    except (BadZipFile, InvalidFileException, OSError, KeyError, ValueError) as error:
        raise DatasetError("Could not read the Online Retail II workbook.") from error

    sheets = dict.fromkeys(SHEETS, 0)
    kinds: Counter = Counter()
    missing: Counter = Counter(dict.fromkeys(FIELDS, 0))
    issues: Counter = Counter()
    eligible: Counter = Counter()
    seen: set[bytes] = set()
    duplicates = 0
    batch = []
    try:
        if set(workbook.sheetnames) != set(SHEETS):
            raise DatasetError("The workbook must contain both Online Retail II worksheets.")
        for name in SHEETS:
            rows = workbook[name].iter_rows(values_only=True)
            if next(rows, None) != HEADERS:
                raise DatasetError("A worksheet has unexpected Online Retail II columns.")
            for row_number, raw in enumerate(rows, 2):
                record = _normalize(raw, name, row_number)
                identity = blake2b(repr(raw).encode("utf-8"), digest_size=16).digest()
                duplicate = identity in seen
                seen.add(identity)
                record["is_duplicate"] = duplicate
                sheets[name] += 1
                kind = record["kind"]
                kinds[kind] += 1
                if duplicate:
                    duplicates += 1
                    record["issues"].append("duplicate")
                elif kind in ("sale", "return"):
                    eligible[kind] += 1
                elif kind == "cancelled" and record["quantity"] < 0:
                    eligible["cancelled_return"] += 1
                issues.update(record["issues"])
                missing.update(issue.removeprefix("missing_") for issue in record["issues"]
                               if issue.startswith("missing_"))
                batch.append(record)
                if len(batch) == BATCH_SIZE:
                    consume_batch(batch)
                    batch = []
        if batch:
            consume_batch(batch)
    finally:
        workbook.close()

    return {
        "total_rows": sum(sheets.values()), "worksheets": sheets, "duplicate_rows": duplicates,
        **{f"{kind}_rows": kinds[kind] for kind in ("sale", "return", "cancelled", "invalid")},
        **{f"analytic_{kind}_rows": eligible[kind] for kind in ("sale", "return", "cancelled_return")},
        "missing_values": dict(missing), "issues": dict(issues),
    }
