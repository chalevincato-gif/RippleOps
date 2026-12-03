from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from rippleops.access import require_admin
from rippleops.db import get_session
from rippleops.import_store import DatasetConflict, import_workbook, latest_run
from rippleops.retail import ATTRIBUTION, LICENSE, SOURCE_PATH, SOURCE_URL, DatasetError

router = APIRouter(prefix="/api/data", tags=["data"])
Database = Annotated[Session, Depends(get_session)]


class ImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    sha256: str
    status: Literal["running", "completed", "failed"]
    started_at: datetime
    finished_at: datetime | None
    error: str | None


class StatusResponse(BaseModel):
    source_url: str
    attribution: str
    license: str
    workbook_available: bool
    latest_run: RunResponse | None
    completed_run: RunResponse | None


class QualityReport(BaseModel):
    total_rows: int
    duplicate_rows: int
    sale_rows: int
    return_rows: int
    cancelled_rows: int
    invalid_rows: int
    missing_values: dict[str, int]
    issues: dict[str, int]
    worksheets: dict[str, int]
    analytic_sale_rows: int
    analytic_return_rows: int
    analytic_cancelled_return_rows: int


class QualityResponse(BaseModel):
    run_id: int | None = None
    report: QualityReport | None = None


class ImportResponse(BaseModel):
    created: bool
    run: RunResponse
    report: QualityReport


@router.get("/status")
def data_status(session: Database) -> StatusResponse:
    return StatusResponse(
        source_url=SOURCE_URL, attribution=ATTRIBUTION, license=LICENSE,
        workbook_available=SOURCE_PATH.is_file(),
        latest_run=latest_run(session), completed_run=latest_run(session, completed=True),
    )


@router.get("/quality")
def data_quality(session: Database) -> QualityResponse:
    run = latest_run(session, completed=True)
    return QualityResponse(run_id=run.id, report=run.quality) if run else QualityResponse()


@router.post(
    "/import", status_code=201, response_model=ImportResponse,
    dependencies=[Depends(require_admin)],
    responses={200: {"model": ImportResponse, "description": "Workbook already imported"}},
)
def start_import(session: Database, response: Response, request: ImportRequest | None = None) -> ImportResponse:
    try:
        run, created = import_workbook(session, SOURCE_PATH)
    except FileNotFoundError as error:
        raise HTTPException(404, "Workbook missing. Run the dataset download command.") from error
    except DatasetConflict as error:
        raise HTTPException(409, str(error)) from error
    except DatasetError as error:
        raise HTTPException(422, str(error)) from error
    if not created:
        response.status_code = 200
    return ImportResponse(created=created, run=run, report=run.quality)
