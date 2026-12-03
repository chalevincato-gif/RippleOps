import json
import logging
from asyncio import to_thread
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from rippleops.analytics import router as analytics_router
from rippleops.api import router
from rippleops.config import get_settings
from rippleops.data_api import router as data_router
from rippleops.db import DatabaseNotConfigured, get_engine
from rippleops.forecast_api import router as forecast_router
from rippleops.inventory_api import router as inventory_router

@asynccontextmanager
async def lifespan(application: FastAPI):
    application.state.forecast_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="forecast")
    try:
        yield
    finally:
        await to_thread(application.state.forecast_worker.shutdown)
        if get_engine.cache_info().currsize:
            await to_thread(get_engine().dispose)


app = FastAPI(title="RippleOps", version="0.1.0", lifespan=lifespan)
if origins := get_settings().cors_origins:
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"],
                       allow_headers=["Authorization", "Content-Type"])
app.include_router(router)
app.include_router(data_router)
app.include_router(analytics_router)
app.include_router(forecast_router)
app.include_router(inventory_router)
logger = logging.getLogger("uvicorn.error")


@app.middleware("http")
async def log_request(request: Request, call_next):
    start = perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        route = getattr(request.scope.get("route"), "path", None)
        logger.info("%s", json.dumps({"event": "http_request", "method": request.method,
                                      "route": route, "status": status,
                                      "duration_ms": round((perf_counter() - start) * 1000, 2)}))


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    details = [{"loc": item["loc"], "type": item["type"], "msg": item["msg"]} for item in error.errors()]
    return JSONResponse(status_code=422, content={"detail": details})


@app.exception_handler(DatabaseNotConfigured)
@app.exception_handler(SQLAlchemyError)
async def database_unavailable(request: Request, error: Exception) -> JSONResponse:
    logger.warning("%s", json.dumps({"event": "database_unavailable", "error_type": type(error).__name__}))
    return JSONResponse(
        status_code=503,
        content={"detail": "Database unavailable. Verify the database connection and migrations."},
    )
