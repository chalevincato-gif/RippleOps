from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from rippleops.analytics import router as analytics_router
from rippleops.api import router
from rippleops.data_api import router as data_router
from rippleops.db import DatabaseNotConfigured
from rippleops.forecast_api import router as forecast_router
from rippleops.inventory_api import router as inventory_router

app = FastAPI(title="RippleOps", version="0.1.0")
app.include_router(router)
app.include_router(data_router)
app.include_router(analytics_router)
app.include_router(forecast_router)
app.include_router(inventory_router)


@app.exception_handler(DatabaseNotConfigured)
@app.exception_handler(SQLAlchemyError)
async def database_unavailable(request: Request, error: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=503,
        content={"detail": "Database unavailable. Verify the database connection and migrations."},
    )
