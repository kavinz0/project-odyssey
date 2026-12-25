"""Entry point on Vercel. It runs the files without installing the project, so the two source folders are added here."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "simulation"), str(ROOT / "backend")]

from odyssey_api.main import app  # noqa: E402

__all__ = ["app"]
