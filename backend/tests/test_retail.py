from datetime import date, datetime
from decimal import Decimal
from io import BytesIO
from urllib.error import URLError
from zipfile import ZipFile

import pytest

from rippleops import retail


@pytest.mark.parametrize(("value", "expected"), [
    (datetime(2011, 2, 3, 8, 15), datetime(2011, 2, 3, 8, 15)),
    (date(2011, 2, 3), datetime(2011, 2, 3)),
    ("2011-02-03 08:15", datetime(2011, 2, 3, 8, 15)),
    ("03/02/2011", None),
    ("2011-02-03T08:15:00+01:00", None),
    (None, None),
])
def test_invoice_dates(value, expected):
    assert retail._parse_date(value) == expected


@pytest.mark.parametrize(("invoice", "quantity", "price", "kind", "issue"), [
    ("499999", 5, "0", "sale", "zero_unit_price"),
    ("499999", -2, "1.25", "return", "negative_quantity"),
    ("C499999", -2, "1.25", "cancelled", "cancellation_invoice"),
    ("C499999", 2, "1.25", "cancelled", "cancellation_invoice"),
    ("499999", 2.1, "1.25", "invalid", "invalid_quantity"),
    ("499999", 0, "1.25", "invalid", "invalid_quantity"),
    ("499999", 1, "-0.5", "invalid", "invalid_unit_price"),
    ("499999", 1, "1.12345", "invalid", "invalid_unit_price"),
])
def test_row_classification(invoice, quantity, price, kind, issue):
    row = (invoice, "00123", None, quantity, "2011-02-03", price, None, "UK")
    record = retail._normalize(row, retail.SHEETS[0], 2)
    assert record["kind"] == kind
    assert issue in record["issues"]
    assert record["stock_code"] == "00123"
    assert record["description"] is None
    assert "missing_description" in record["issues"]
    assert "missing_customer_id" in record["issues"]
    assert "customer_id" not in record
    if kind != "invalid":
        assert record["unit_price"] == Decimal(price)


def test_missing_product_is_preserved_and_invalid():
    record = retail._normalize(
        ("499999", " ", "Paper", 1, date(2011, 2, 3), 1, 42, "UK"), retail.SHEETS[1], 8,
    )
    assert record["kind"] == "invalid"
    assert record["quantity"] == 1
    assert record["stock_code"] is None
    assert "missing_stock_code" in record["issues"]
    assert record["row_number"] == 8


def test_download_keeps_workbook_and_reuses_local_copy(tmp_path, monkeypatch):
    target = tmp_path / "raw" / retail.FILENAME
    monkeypatch.setattr(retail, "SOURCE_PATH", target)
    zipped = BytesIO()
    with ZipFile(zipped, "w") as archive:
        archive.writestr(retail.FILENAME, b"original workbook bytes")
    monkeypatch.setattr(retail, "urlopen", lambda url, timeout: BytesIO(zipped.getvalue()))
    assert retail.download_dataset() == target
    assert target.read_bytes() == b"original workbook bytes"

    def download_failed(*args, **kwargs):
        raise URLError("no network")

    monkeypatch.setattr(retail, "urlopen", download_failed)
    assert retail.download_dataset() == target
    failed_target = tmp_path / "failed" / retail.FILENAME
    monkeypatch.setattr(retail, "SOURCE_PATH", failed_target)
    with pytest.raises(retail.DatasetError, match="Could not download"):
        retail.download_dataset()
    assert not failed_target.exists()
