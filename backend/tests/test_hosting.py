"""Vercel runs the files as they are, without installing the project as a package."""

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

START = """
import importlib.util, sys
root, file, name = sys.argv[1:]
sys.path = [p for p in sys.path if not p.startswith((root + "/simulation", root + "/backend"))]
spec = importlib.util.spec_from_file_location("entry", file)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
from odyssey_api import runs
print(getattr(module, name).title, "keeps flights for", runs.KEEP_DAYS, "days")
"""


def test_the_server_starts_from_the_entry_point_in_vercel_json(tmp_path):
    service = json.loads((ROOT / "vercel.json").read_text())["services"]["api"]
    module, name = service["entrypoint"].split(":")
    file = ROOT / f"{module.replace('.', '/')}.py"
    assert [str(file.relative_to(ROOT))] == list(service["functions"])
    result = subprocess.run(
        [sys.executable, "-c", START, str(ROOT), str(file), name],
        cwd=tmp_path,
        env={**os.environ, "DATABASE_URL": f"sqlite:///{tmp_path / 'start.db'}"},
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    assert "ODYSSEY" in result.stdout
    assert "keeps flights for 30 days" in result.stdout
