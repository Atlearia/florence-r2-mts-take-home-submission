"""FastAPI entry point for Vercel and local Uvicorn."""

from florence import practice
from florence.db import settings
from florence.server import create_app

config = settings()
local = (
    config.get("FLORENCE_STORAGE") == "sqlite"
    and config.get("FLORENCE_DEMO") != "1"
    and not config.get("VERCEL")
)
app = create_app(
    config=config,
    practice=practice.application() if local and practice.DATABASE.is_file() else None,
)
