from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers import chat, extract, promises, recommendations, route_options, routes, vessels

app = FastAPI(title="Promise Ledger API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(vessels.router)
app.include_router(routes.router)
app.include_router(route_options.router)
app.include_router(promises.router)
app.include_router(extract.router)
app.include_router(recommendations.router)
app.include_router(chat.router)


@app.get("/")
async def read_root():
    return {"status": "Smart Maritime Operations Assistant API is running"}


@app.get("/health")
async def health():
    return {"status": "ok"}
