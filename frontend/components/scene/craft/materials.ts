import * as THREE from "three";

/** Procedural surface textures. Everything is drawn once on a canvas at start-up, so no image files are needed. */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tileable value noise, 0 to 1. */
function noiseField(size: number, cells: number, seed: number): Float32Array {
  const r = rng(seed);
  const g = Float32Array.from({ length: cells * cells }, r);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells;
      const v = (y / size) * cells;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const sm = (t: number) => t * t * (3 - 2 * t);
      const fx = sm(u - i);
      const fy = sm(v - j);
      const at = (a: number, b: number) => g[((b + cells) % cells) * cells + ((a + cells) % cells)];
      out[y * size + x] =
        (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
    }
  return out;
}

function normalMap(h: Float32Array, size: number, strength: number): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
      const l = Math.hypot(nx, ny, 1);
      const k = (y * size + x) * 4;
      d[k] = ((nx / l) * 0.5 + 0.5) * 255;
      d[k + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      d[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      d[k + 3] = 255;
    }
  return finish(new THREE.DataTexture(d, size, size), false);
}

function finish<T extends THREE.Texture>(t: T, color: boolean): T {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function canvas(size: number, h = size) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: true })!] as const;
}

/** Folded foil: sharp creases from ridged noise. */
function crinkle(size: number): THREE.DataTexture {
  const h = new Float32Array(size * size);
  [6, 13, 27, 51].forEach((cells, o) => {
    const n = noiseField(size, cells, 91 + o * 17);
    const amp = [1, 0.7, 0.42, 0.2][o];
    for (let i = 0; i < h.length; i++) h[i] += amp * Math.abs(n[i] * 2 - 1);
  });
  return normalMap(h, size, 5);
}

function solarCells(): THREE.CanvasTexture {
  const [c, x] = canvas(1024);
  const r = rng(5);
  x.fillStyle = "#aeb4bf";
  x.fillRect(0, 0, 1024, 1024);
  const n = 8;
  const w = 1024 / n;
  const hgt = w / 2;
  for (let j = 0; j < n * 2; j++)
    for (let i = 0; i < n; i++) {
      const l = 12 + r() * 5;
      const g = x.createLinearGradient(i * w, j * hgt, i * w + w, j * hgt + hgt);
      g.addColorStop(0, `hsl(${222 + r() * 8} 62% ${l + 3}%)`);
      g.addColorStop(1, `hsl(${226 + r() * 8} 68% ${l - 2}%)`);
      x.fillStyle = g;
      // Clipped corners, as on space cells cut from round wafers.
      const [a, b, W, H, k] = [i * w + 2, j * hgt + 2, w - 4, hgt - 4, 9];
      x.beginPath();
      x.moveTo(a + k, b);
      x.lineTo(a + W - k, b);
      x.lineTo(a + W, b + k);
      x.lineTo(a + W, b + H);
      x.lineTo(a, b + H);
      x.lineTo(a, b + k);
      x.fill();
      x.fillStyle = "rgb(190 200 220 / 0.28)";
      for (let f = 1; f < 16; f++) x.fillRect(a + (f * W) / 16, b, 1, H);
      x.fillStyle = "rgb(205 212 226 / 0.75)";
      x.fillRect(a, b + H - 5, W, 2);
    }
  return finish(new THREE.CanvasTexture(c), true);
}

/** Debris-shield panels with seams and fasteners. Returns colour and normal maps. */
function panels(): [THREE.CanvasTexture, THREE.DataTexture] {
  const size = 512;
  const [c, x] = canvas(size);
  const h = new Float32Array(size * size).fill(1);
  const stain = noiseField(size, 5, 31);
  const fine = noiseField(size, 60, 32);
  const r = rng(77);
  x.fillStyle = "#fff";
  x.fillRect(0, 0, size, size);
  const cut = (x0: number, y0: number, w: number, hh: number) => {
    for (let y = y0; y < y0 + hh; y++) for (let q = x0; q < x0 + w; q++) h[(y % size) * size + (q % size)] = 0;
    x.fillRect(x0, y0, w, hh);
  };
  for (let row = 0; row < 4; row++) {
    const cols = row % 2 ? 3 : 4;
    for (let i = 0; i < cols; i++) {
      const w = size / cols;
      x.fillStyle = `rgb(120 130 148 / ${0.04 + r() * 0.12})`;
      x.fillRect(i * w, row * 128, w, 128);
      x.fillStyle = "rgb(58 66 80 / 0.7)";
      cut(Math.floor(i * w), row * 128, 3, 128);
      x.fillStyle = "rgb(70 78 92 / 0.55)";
      for (let k = 1; k < 6; k++) {
        cut(Math.floor(i * w) + 9, row * 128 + Math.floor((k * 128) / 6), 3, 3);
        cut(Math.floor(i * w + w) - 9, row * 128 + Math.floor((k * 128) / 6), 3, 3);
      }
    }
    x.fillStyle = "rgb(58 66 80 / 0.7)";
    cut(0, row * 128, size, 3);
  }
  const im = x.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const k = 0.9 + 0.1 * stain[i] - 0.05 * fine[i];
    for (let q = 0; q < 3; q++) im.data[i * 4 + q] *= k;
  }
  x.putImageData(im, 0, 0);
  return [finish(new THREE.CanvasTexture(c), true), normalMap(h, size, 0.9)];
}

function radiatorStripes(): THREE.CanvasTexture {
  const [c, x] = canvas(256);
  x.fillStyle = "#fff";
  x.fillRect(0, 0, 256, 256);
  x.fillStyle = "rgb(110 120 138 / 0.4)";
  for (let i = 0; i < 8; i++) x.fillRect(0, i * 32, 256, 2);
  x.fillStyle = "rgb(70 78 92 / 0.6)";
  x.fillRect(0, 0, 3, 256);
  return finish(new THREE.CanvasTexture(c), true);
}

/** Alignment target: black field, white bars and ring. */
function alignmentTarget(): THREE.CanvasTexture {
  const [c, x] = canvas(256);
  x.fillStyle = "#0a0c10";
  x.fillRect(0, 0, 256, 256);
  x.strokeStyle = "#f4f6fa";
  x.lineWidth = 7;
  x.beginPath();
  x.arc(128, 128, 104, 0, 7);
  x.stroke();
  x.fillStyle = "#f4f6fa";
  x.fillRect(122, 14, 12, 74);
  x.fillRect(122, 168, 12, 74);
  x.fillRect(14, 122, 74, 12);
  x.fillRect(168, 122, 74, 12);
  return finish(new THREE.CanvasTexture(c), true);
}

export type MatName =
  | "white" | "grey" | "gold" | "silver" | "dark" | "metal" | "steel" | "solar" | "array" | "radiator" | "glass"
  | "target" | "cross" | "nozzle" | "lamp" | "red" | "green";

let cache: Record<MatName, THREE.MeshStandardMaterial> | null = null;

export function materials(): Record<MatName, THREE.MeshStandardMaterial> {
  if (cache) return cache;
  const foil = crinkle(512);
  const [pc, pn] = panels();
  const M = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  cache = {
    white: M({ color: "#d9dde3", map: pc, normalMap: pn, roughness: 0.62, metalness: 0.02 }),
    grey: M({ color: "#8a929e", map: pc, normalMap: pn, roughness: 0.55, metalness: 0.25 }),
    gold: M({ color: "#d39a3c", normalMap: foil, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.3, metalness: 0.95 }),
    silver: M({ color: "#b9bfc9", normalMap: foil, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.36, metalness: 0.9 }),
    dark: M({ color: "#1d2128", roughness: 0.7, metalness: 0.25 }),
    metal: M({ color: "#a9b0ba", roughness: 0.38, metalness: 0.95 }),
    steel: M({ color: "#5c636e", roughness: 0.45, metalness: 0.85 }),
    solar: M({ color: "#ffffff", map: solarCells(), roughness: 0.24, metalness: 0.35, envMapIntensity: 1.3 }),
    array: M({ color: "#8c6b42", roughness: 0.75, metalness: 0.1 }),
    radiator: M({ color: "#eef1f5", map: radiatorStripes(), roughness: 0.45, metalness: 0.05 }),
    glass: M({ color: "#05070b", roughness: 0.06, metalness: 0.4, envMapIntensity: 1.6 }),
    target: M({ color: "#ffffff", map: alignmentTarget(), roughness: 0.8, metalness: 0, emissive: "#ffffff", emissiveIntensity: 0.12 }),
    cross: M({ color: "#ffffff", roughness: 0.6, metalness: 0, emissive: "#ffffff", emissiveIntensity: 0.25 }),
    nozzle: M({ color: "#3a3532", roughness: 0.42, metalness: 0.9, side: THREE.DoubleSide }),
    lamp: M({ color: "#ffffff", emissive: "#fff3dc", emissiveIntensity: 2.2 }),
    red: M({ color: "#300", emissive: "#ff2a20", emissiveIntensity: 1.6 }),
    green: M({ color: "#030", emissive: "#21ff6a", emissiveIntensity: 1.2 }),
  };
  return cache;
}
