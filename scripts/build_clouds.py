"""Builds the cloud map from two days of NASA VIIRS true-colour imagery.

Input, in assets-src/ (not in the repository, download from NASA Worldview / GIBS, layer
VIIRS_SNPP_CorrectedReflectance_TrueColor, equirectangular, 4096 px per hemisphere):
    sat_2023-03-20_W.jpg  sat_2023-03-20_E.jpg  sat_2023-03-22_W.jpg  sat_2023-03-22_E.jpg
Output: frontend/public/textures/earth-clouds-{8k,4k,2k}.webp, grey = cloud opacity.

    uv run --with scipy python scripts/build_clouds.py
"""

from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parent.parent
Image.MAX_IMAGE_PIXELS = None


def load(day: str) -> np.ndarray:
    parts = [np.asarray(Image.open(ROOT / f"assets-src/sat_{day}_{h}.jpg").convert("RGB"), np.float32) for h in "WE"]
    return np.concatenate(parts, 1) / 255


def smooth(a: float, b: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cloud(rgb: np.ndarray) -> np.ndarray:
    """Clouds are bright in every channel. Coloured ground raises the threshold with its saturation."""
    lo = rgb.min(-1)
    sat = rgb.max(-1) - lo
    base = 0.26 + 0.85 * sat
    return np.clip((lo - base) / np.maximum(0.97 - base, 0.05), 0, 1)


a, b = load("2023-03-20"), load("2023-03-22")
h, w = a.shape[:2]
x = (np.arange(w, dtype=np.float32) + 0.5) / w * 1600
y = (np.arange(h, dtype=np.float32) + 0.5)[:, None] / h * 800
lat = 90 - y / 800 * 180

# Sun glint lies in one stripe per orbit, 25.4 degrees apart, and on the two days at different longitudes.
centre = 340 + (y - 400) * 0.2
off = (x[None, :] - centre + 56.4) % 112.8 - 56.4
stripe = (1 - smooth(13, 24, np.abs(off))) * smooth(285, 320, y) * (1 - smooth(480, 520, y))

c = cloud(a) * (1 - stripe) + cloud(b) * stripe
void = a.max(-1) < 0.02
fill = gaussian_filter(void.astype(np.float32), 24)
# Snow and sea ice look like cloud here and are already white in the surface map.
snow = np.maximum(smooth(52, 68, lat), smooth(62, 70, -lat))
c = c * (1 - 0.72 * snow)
c = c * (1 - np.clip(fill * 2, 0, 1)) + 0.12 * np.clip(fill * 2, 0, 1)
c = np.where(void, 0.12, c)

img = Image.fromarray((np.clip(c, 0, 1) ** 0.85 * 255).astype(np.uint8))
print("mean opacity", round(float(c.mean()), 3))
for name, width, q in (("8k", 8192, 72), ("4k", 4096, 80), ("2k", 2048, 82)):
    out = ROOT / f"frontend/public/textures/earth-clouds-{name}.webp"
    (img if width == w else img.resize((width, width // 2), Image.LANCZOS)).convert("RGB").save(
        out, quality=q, method=5
    )
    print(out.name, out.stat().st_size // 1024, "kB")
