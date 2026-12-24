import { COL, WIDTH, type Column } from "./columns";

const EMPTY = new Float64Array(0);

/**
 * Recorded states in growing typed arrays, one per column. Rows are only appended or cut from the end.
 * `version` changes with every mutation, so derived data can be cached against it.
 */
export class History {
  rows = 0;
  version = 0;
  /** Changes when rows are removed or replaced. Appending keeps it. */
  epoch = 0;
  private cap = 0;
  private cols: Float64Array[] = Array.from({ length: WIDTH }, () => EMPTY);
  private cache = new Map<string, { version: number; data: Float64Array }>();

  static from(data: Float64Array): History {
    const h = new History();
    h.append(data);
    return h;
  }

  /** Build from named columns; everything else is NaN. Used for stand-alone orbit analysis. */
  static fromColumns(rows: number, given: Partial<Record<Column, ArrayLike<number>>>): History {
    const data = new Float64Array(rows * WIDTH).fill(NaN);
    for (const [k, v] of Object.entries(given)) data.set(v as ArrayLike<number>, COL[k as Column] * rows);
    return History.from(data);
  }

  append(block: Float64Array): void {
    const n = block.length / WIDTH;
    if (!n) return;
    const need = this.rows + n;
    if (need > this.cap) {
      this.cap = Math.max(need, Math.ceil(this.cap * 1.7), 512);
      this.cols = this.cols.map((c) => {
        const g = new Float64Array(this.cap);
        g.set(c.subarray(0, this.rows));
        return g;
      });
    }
    for (let c = 0; c < WIDTH; c++) this.cols[c].set(block.subarray(c * n, (c + 1) * n), this.rows);
    this.rows = need;
    this.version++;
  }

  /** Drop every row recorded at or after time t. */
  truncate(t: number): void {
    const times = this.cols[0];
    let n = this.rows;
    while (n > 0 && times[n - 1] >= t - 1e-6) n--;
    if (n === this.rows) return;
    this.rows = n;
    this.version++;
    this.epoch++;
  }

  col(name: Column): Float64Array {
    return this.cols[COL[name]].subarray(0, this.rows);
  }

  at(name: Column, i: number): number {
    return i >= 0 && i < this.rows ? this.cols[COL[name]][i] : NaN;
  }

  get start(): number {
    return this.rows ? this.cols[0][0] : 0;
  }

  get end(): number {
    return this.rows ? this.cols[0][this.rows - 1] : 0;
  }

  /** Last row at or before t. */
  index(t: number): number {
    if (!this.rows) return -1;
    const a = this.cols[0];
    let lo = 0;
    let hi = this.rows - 1;
    if (t >= a[hi]) return hi;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (a[mid] <= t + 1e-9) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** A column computed from others, cached until the data changes. */
  derived(key: string, fn: (h: History) => Float64Array): Float64Array {
    const hit = this.cache.get(key);
    if (hit?.version === this.version) return hit.data;
    const data = fn(this);
    this.cache.set(key, { version: this.version, data });
    return data;
  }

  magnitude(a: Column, b: Column, c: Column): Float64Array {
    return this.derived(`mag:${a}`, () => {
      const [x, y, z] = [this.col(a), this.col(b), this.col(c)];
      return x.map((v, i) => Math.hypot(v, y[i], z[i]));
    });
  }

  /** Length of the difference between two vectors, for example truth minus estimate. */
  distance(a: [Column, Column, Column], b: [Column, Column, Column]): Float64Array {
    return this.derived(`dist:${a[0]}:${b[0]}`, () => {
      const p = a.map((k) => this.col(k));
      const q = b.map((k) => this.col(k));
      return p[0].map((v, i) => Math.hypot(v - q[0][i], p[1][i] - q[1][i], p[2][i] - q[2][i]));
    });
  }

  difference(a: Column, b: Column): Float64Array {
    return this.derived(`diff:${a}:${b}`, () => {
      const q = this.col(b);
      return this.col(a).map((v, i) => v - q[i]);
    });
  }
}

export const POS: [Column, Column, Column] = ["x", "y", "z"];
export const VEL: [Column, Column, Column] = ["vx", "vy", "vz"];
export const EPOS: [Column, Column, Column] = ["ex", "ey", "ez"];
export const EVEL: [Column, Column, Column] = ["evx", "evy", "evz"];
export const RPOS: [Column, Column, Column] = ["rx", "ry", "rz"];
export const RVEL: [Column, Column, Column] = ["rvx", "rvy", "rvz"];

export const trackingError = (h: History) => h.distance(POS, RPOS);
export const estimationError = (h: History) => h.distance(POS, EPOS);
export const velocityEstimationError = (h: History) => h.distance(VEL, EVEL);
export const relativeSpeed = (h: History) => h.magnitude("vx", "vy", "vz");
export const commandedAcceleration = (h: History) => h.magnitude("ax", "ay", "az");
