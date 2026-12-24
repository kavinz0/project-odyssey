"""Compact transport and storage for history rows.

Layout: magic "ODY1", uint32 header length, JSON header padded with spaces so the data starts on an 8-byte
boundary, then float64 little-endian values, column by column.
"""

from __future__ import annotations

import json
import struct
import zlib

import numpy as np

from .columns import WIDTH

MAGIC = b"ODY1"


def pack(rows: np.ndarray) -> bytes:
    """Compressed column-major block for the database."""
    return zlib.compress(np.asarray(rows, "<f8").T.tobytes(), 3)


def unpack(blob: bytes) -> np.ndarray:
    return np.frombuffer(zlib.decompress(blob), "<f8").reshape(WIDTH, -1).T


def message(header: dict, rows: np.ndarray) -> bytes:
    rows = np.asarray(rows, "<f8").reshape(-1, WIDTH)
    head = json.dumps({**header, "rows": len(rows), "width": WIDTH}, separators=(",", ":"), allow_nan=False).encode()
    head += b" " * (-(len(head) + 8) % 8)
    return MAGIC + struct.pack("<I", len(head)) + head + rows.T.tobytes()


def parse(data: bytes) -> tuple[dict, np.ndarray]:
    if data[:4] != MAGIC:
        raise ValueError("not an ODYSSEY history block")
    n = struct.unpack("<I", data[4:8])[0]
    return json.loads(data[8 : 8 + n]), np.frombuffer(data[8 + n :], "<f8").reshape(WIDTH, -1).T
