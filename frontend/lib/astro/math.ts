/** Small vector and quaternion helpers on plain arrays. Quaternions are scalar last, as in the engine and three.js. */

export type Arr = number[] | Float64Array;

export const dot = (a: Arr, b: Arr) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: Arr) => Math.hypot(a[0], a[1], a[2]);
export const sub = (a: Arr, b: Arr): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Arr, k: number): number[] => [a[0] * k, a[1] * k, a[2] * k];
export const add = (a: Arr, b: Arr): number[] => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const unit = (a: Arr): number[] => scale(a, 1 / norm(a));
export const cross = (a: Arr, b: Arr): number[] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Rotate v by quaternion q, writing into out. */
export function rotate(q: Arr, v: Arr, out: Arr): Arr {
  const [x, y, z, w] = [q[0], q[1], q[2], q[3]];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  const [vx, vy, vz] = [v[0], v[1], v[2]];
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}

/** Quaternion of the rotation whose matrix columns are the given orthonormal axes. */
export function quatFromAxes(x: Arr, y: Arr, z: Arr, out: Arr = [0, 0, 0, 1]): Arr {
  const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    out[3] = 0.25 / s;
    out[0] = (m21 - m12) * s;
    out[1] = (m02 - m20) * s;
    out[2] = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    out[3] = (m21 - m12) / s;
    out[0] = 0.25 * s;
    out[1] = (m01 + m10) / s;
    out[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    out[3] = (m02 - m20) / s;
    out[0] = (m01 + m10) / s;
    out[1] = 0.25 * s;
    out[2] = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    out[3] = (m10 - m01) / s;
    out[0] = (m02 + m20) / s;
    out[1] = (m12 + m21) / s;
    out[2] = 0.25 * s;
  }
  return out;
}

/** LVLH to ECI for a target state: x radial outward, y along-track, z orbit normal. */
export function lvlhQuaternion(r: Arr, v: Arr, out: Arr = [0, 0, 0, 1]): Arr {
  const x = unit(r);
  const z = unit(cross(r, v));
  return quatFromAxes(x, cross(z, x), z, out);
}

export function slerp(a: Arr, b: Arr, k: number, out: Arr): Arr {
  let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sg = c < 0 ? -1 : 1;
  c = Math.abs(c);
  let p = 1 - k;
  let q = k * sg;
  if (c < 0.9995) {
    const th = Math.acos(c);
    const s = Math.sin(th);
    p = Math.sin(p * th) / s;
    q = (Math.sin(k * th) / s) * sg;
  }
  let n = 0;
  for (let i = 0; i < 4; i++) {
    out[i] = p * a[i] + q * b[i];
    n += out[i] * out[i];
  }
  n = Math.sqrt(n);
  for (let i = 0; i < 4; i++) out[i] /= n;
  return out;
}
