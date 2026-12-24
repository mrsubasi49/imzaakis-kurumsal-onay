import os
import shutil
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import COMPANY_NAME, SMTP_ENABLED, SMTP_HOST
from .database import Base, SessionLocal, engine
from .routers import (
    admin_router,
    auth_router,
    documents_router,
    guest_router,
    notifications_router,
)
from .seed import seed_initial_data


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="İmzaAkış · Kurumsal Doküman Onay ve Dijital İmza API",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://localhost:8000",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in cors_origins if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(admin_router.router)
app.include_router(documents_router.router)
app.include_router(guest_router.router)
app.include_router(notifications_router.router)


@app.get("/api/health", tags=["Sistem"])
def health_check():
    lo_installed = bool(shutil.which("soffice") or shutil.which("libreoffice"))
    return {
        "status": "ok",
        "company_name": COMPANY_NAME,
        "mail_mode": "SMTP" if (SMTP_ENABLED and SMTP_HOST) else "SIMULATED_OUTBOX",
        "office_converter": "LIBREOFFICE_HEADLESS" if lo_installed else "PYTHON_BUILT_IN",
    }


# Production on-premise single-server mode: serve frontend/dist if built
FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        target = FRONTEND_DIST / full_path
        if full_path and target.exists() and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
