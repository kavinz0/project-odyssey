"""Reference library. Journal and book metadata was checked against Crossref on 2026-12-24.

Entries without a DOI are standards or reports with a stable public page. Notes are this project's own words.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def entries() -> dict[str, dict]:
    data = json.loads((Path(__file__).parent / "library.json").read_text())
    return {e["key"]: e for e in data}


def cite(key: str) -> str:
    e = entries()[key]
    names = [a.split()[-1] for a in e["authors"]]
    who = names[0] if len(names) == 1 else " and ".join(names) if len(names) == 2 else f"{names[0]} et al."
    return f"({who}, {e['year']})"


def full(key: str) -> str:
    e = entries()[key]
    names = e["authors"] if len(e["authors"]) <= 4 else [*e["authors"][:3], "et al."]
    s = f"{', '.join(names)} ({e['year']}). {e['title']}. {e['venue']}"
    if e.get("volume"):
        s += f" {e['volume']}" + (f"({e['issue']})" if e.get("issue") else "")
    if e.get("pages"):
        s += f", {e['pages']}"
    return s + "." + (f" doi:{e['doi']}" if e.get("doi") else "")
