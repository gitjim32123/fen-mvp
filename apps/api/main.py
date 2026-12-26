from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from apps.api.routes import router
from fen_routing.core.config import Settings


def create_app() -> FastAPI:
    settings = Settings.from_env()
    app = FastAPI(
        title="FEN Routing Intelligence API",
        version="0.1.0",
        description="Standalone deterministic routing API. AI must not estimate route times.",
    )
    app.state.settings = settings
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_allow_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "apikey", "x-client-info", "*"],
    )
    app.include_router(router)
    return app


app = create_app()
