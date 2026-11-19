import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers import chat, extract, inbox, monitoring, promises, recommendations, trips, vessels
from app.services import monitoring_service
from app.services.ml_prediction_service import get_ml_prediction_service

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Load the ML fuel benchmark eagerly so startup logs say clearly whether XGBoost is active or inactive.
    # It never raises: a missing/unreadable model only disables the benchmark, never the API.
    ml = await asyncio.to_thread(get_ml_prediction_service)
    if ml.active:
        log.info("ML fuel benchmark: ACTIVE %s", ml.metadata())
    else:
        log.warning("ML fuel benchmark: INACTIVE (%s). Trip plans return ml_fuel_benchmark.status='model_unavailable'.",
                    ml.fallback_reason)
    try:
        await monitoring_service.ensure_schema()  # CREATE TABLE IF NOT EXISTS: also works on an existing DB
    except Exception:
        log.exception("Could not create monitoring tables (is the database up?)")
    task = asyncio.create_task(monitoring_service.monitor_loop()) if settings.monitor_enabled else None
    yield
    if task:
        task.cancel()


app = FastAPI(title="Promise Ledger API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(vessels.router)
app.include_router(promises.router)
app.include_router(extract.router)
app.include_router(inbox.router)
app.include_router(recommendations.router)
app.include_router(chat.router)
app.include_router(trips.router)
app.include_router(monitoring.router)


@app.get("/")
async def read_root():
    return {"status": "Smart Maritime Operations Assistant API is running"}


@app.get("/health")
async def health():
    return {"status": "ok", "ml_fuel_benchmark": get_ml_prediction_service().metadata()}
