"""Entry point on Vercel. It runs the files without installing the project, so the two source folders are added here."""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "simulation"), str(ROOT / "backend")]

# The free database holds 1 GB, so the public site does not keep flights for ever.
os.environ.setdefault("ODYSSEY_KEEP_DAYS", "30")

from odyssey_api.main import app  # noqa: E402

__all__ = ["app"]
