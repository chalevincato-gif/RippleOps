from fastapi import FastAPI

from rippleops.api import router

app = FastAPI(title="RippleOps", version="0.1.0")
app.include_router(router)
