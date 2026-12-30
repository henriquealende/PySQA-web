"""PySQA Web — FastAPI entry point."""
from __future__ import annotations

import os
import traceback
import uuid
from pathlib import Path

from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from accounts import db as accounts_db
from accounts.gating import AccountRequired
from accounts.google import register_from_env as register_google
from accounts.web import error_response as account_error
from routers import audio, processing, export, frf, feedback, auralization, limits_info, reference_sounds, example_sounds, example_frf, flow, auth, me
from services.audio_service import ChannelError, SectionError
from services.session_store import InvalidIdError, audio_ram_mb, load_all_sessions, start_janitor
from utils import limits, provenance
from version import __version__
from utils.lang import msg, set_lang

# ── App ───────────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    load_all_sessions()
    start_janitor()
    register_google()      # optional sign-in: only with both keys set (#380)
    accounts_db.start()    # optional (DATABASE_URL); connects and migrates in the background, never delays the start
    yield
    accounts_db.stop()

# The API docs live under /api so that /docs (and /redoc) reach the SPA: /docs/:page is the app's Documentation (#90).
app = FastAPI(title="PySQA Web API", version=__version__, lifespan=lifespan,
              docs_url="/api/docs", redoc_url="/api/redoc", openapi_url="/api/openapi.json")

# The site and its API share one origin (FastAPI serves the built frontend; the Vite dev server proxies /api), so the browser
# needs no CORS for them. Other origins are refused unless listed in PYSQA_CORS_ORIGINS (comma-separated, e.g.
# "https://example.org,https://other.org"); the local dev servers are always allowed (issue #40).
DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://127.0.0.1:4173"]
CORS_ORIGINS = DEV_ORIGINS + [o.strip().rstrip("/") for o in os.environ.get("PYSQA_CORS_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

# ── Language of the messages (the browser sends X-Lang: pt | en) ──────────────
class LanguageMiddleware:
    """Plain ASGI middleware (not @app.middleware("http"): that kind wraps the request and breaks
    request.is_disconnected(), which the queue of heavy calculations relies on to drop abandoned requests)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            h = dict(scope.get("headers") or [])
            set_lang((h.get(b"x-lang") or h.get(b"accept-language") or b"").decode("latin-1"))
        await self.app(scope, receive, send)


app.add_middleware(LanguageMiddleware)


# ── Global error handler ──────────────────────────────────────────────────────
@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # The full traceback stays in the server log; the client only gets a generic message and an id to quote.
    error_id = uuid.uuid4().hex[:8]
    tb = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    print(f"\n=== UNHANDLED EXCEPTION [{error_id}] {request.method} {request.url.path} ===")
    print(tb)
    print("===========================\n")
    return JSONResponse(
        status_code=500,
        content={
            "detail": msg(f"Erro interno do servidor (id {error_id}).", f"Internal server error (id {error_id})."),
            "error_id": error_id,
        },
    )


@app.exception_handler(InvalidIdError)
async def invalid_id_handler(request: Request, exc: InvalidIdError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(SectionError)
async def section_handler(request: Request, exc: SectionError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(ChannelError)
async def channel_handler(request: Request, exc: ChannelError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(accounts_db.DatabaseUnavailable)
async def database_unavailable_handler(request: Request, exc: accounts_db.DatabaseUnavailable):
    response = account_error("accounts_unavailable")
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(AccountRequired)
async def account_required_handler(request: Request, exc: AccountRequired):
    response = account_error("account_required")
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(limits.ResourceLimitError)
async def resource_limit_handler(request: Request, exc: limits.ResourceLimitError):
    return JSONResponse(status_code=413, content={"detail": str(exc)})


@app.exception_handler(limits.RequestCancelled)
async def request_cancelled_handler(request: Request, exc: limits.RequestCancelled):
    return JSONResponse(status_code=499, content={"detail": msg("A requisição foi cancelada.", "The request was cancelled.")})     # nobody is listening


@app.exception_handler(limits.ServerBusyError)
async def server_busy_handler(request: Request, exc: limits.ServerBusyError):
    return JSONResponse(status_code=503, content={"detail": str(exc)})

# ── API routers ───────────────────────────────────────────────────────────────
app.include_router(audio.router,      prefix="/api/audio",      tags=["audio"])
app.include_router(processing.router, prefix="/api/processing", tags=["processing"])
app.include_router(export.router,     prefix="/api/export",     tags=["export"])
app.include_router(frf.router,        prefix="/api/frf",        tags=["frf"])
app.include_router(feedback.router,   prefix="/api/feedback",   tags=["feedback"])
app.include_router(auralization.router, prefix="/api/auralization", tags=["auralization"])
app.include_router(limits_info.router, prefix="/api/limits", tags=["limits"])
app.include_router(reference_sounds.router, prefix="/api/reference-sounds", tags=["reference"])
app.include_router(example_sounds.router, prefix="/api/example-sounds", tags=["reference"])
app.include_router(example_frf.router, prefix="/api/example-frf", tags=["reference"])
app.include_router(flow.router, prefix="/api/flow", tags=["flow"])
app.include_router(auth.router, prefix="/api/auth", tags=["accounts"])      # optional accounts (#380); off without
app.include_router(me.router, prefix="/api/me", tags=["accounts"])          # DATABASE_URL or a configured provider


@app.get("/api/health")
def health():
    import importlib
    deps = ["scipy", "numpy", "mosqito", "soundfile", "openpyxl"]
    status = {}
    for dep in deps:
        try:
            m = importlib.import_module(dep)
            status[dep] = getattr(m, "__version__", "ok")
        except ImportError as e:
            status[dep] = f"MISSING: {e}"
    return {"status": "ok", "version": __version__, "dependencies": status, "libraries": provenance.library_versions(),
            "limits": limits.describe(audio_ram_mb()),
            "accounts": accounts_db.status()}    # last known state: the health check never waits for the database


@app.get("/api/version")
def version():
    """Application version and the versions of the libraries that decide the numbers (also written into every export)."""
    return provenance.version_info()


# ── Serve built frontend (must come AFTER API routes) ─────────────────────────
DIST = Path(os.environ.get("PYSQA_DIST_DIR") or (Path(__file__).parent.parent / "frontend" / "dist"))

if DIST.exists():
    # Serve static assets (JS, CSS, images)
    assets_dir = DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    # An unknown API address is a JSON 404, not the web page: it must stay before the SPA fallback.
    @app.get("/api/{path:path}", include_in_schema=False)
    def unknown_api(path: str):
        return JSONResponse(status_code=404, content={"detail": msg("Endereço da API não encontrado. Recarregue a página.",
                                                                     "API address not found. Reload the page.")})

    # SPA fallback — serve static file if it exists, otherwise return index.html
    @app.get("/{full_path:path}")
    def spa_fallback(full_path: str):
        # Serve only files that resolve to a place inside DIST (encoded ".." segments must not escape it).
        try:
            candidate = (DIST / full_path).resolve()
            if candidate.is_relative_to(DIST.resolve()) and candidate.is_file():
                return FileResponse(str(candidate))
        except (OSError, ValueError):
            pass
        return FileResponse(str(DIST / "index.html"))
else:
    @app.get("/")
    def root():
        return {"message": "Frontend not built. Run: cd frontend && npm run build"}
