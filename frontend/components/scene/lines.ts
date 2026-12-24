import * as THREE from "three";

const quad = new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]);

const vertexShader = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  attribute vec2 aA;   // opacity, distance along the line
  attribute vec2 aB;
  uniform vec2 uSize;
  uniform float uWidth;
  varying float vAlpha;
  varying float vDist;
  varying float vSide;
  void main() {
    vec4 s = modelViewMatrix * vec4(aStart, 1.0);
    vec4 e = modelViewMatrix * vec4(aEnd, 1.0);
    vec2 a = aA;
    vec2 b = aB;
    // Cut the segment at the near plane; projecting points behind the camera would flip them.
    float near = -projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0) * 1.02;
    if (s.z > near && e.z > near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (s.z > near) { float k = (near - s.z) / (e.z - s.z); s = mix(s, e, k); a = mix(a, b, k); }
    else if (e.z > near) { float k = (near - s.z) / (e.z - s.z); e = mix(s, e, k); b = mix(a, b, k); }
    vec4 cs = projectionMatrix * s;
    vec4 ce = projectionMatrix * e;
    vec2 d = (ce.xy / ce.w - cs.xy / cs.w) * uSize;
    d = length(d) > 1e-6 ? normalize(d) : vec2(1.0, 0.0);
    vec2 n = vec2(-d.y, d.x) * position.x * (uWidth * 0.5 + 0.75);
    vec4 c = mix(cs, ce, position.y);
    // Small overlap along the line hides the joints.
    c.xy += (n + d * (position.y * 2.0 - 1.0) * 0.4) / uSize * 2.0 * c.w;
    gl_Position = c;
    vec2 m = mix(a, b, position.y);
    vAlpha = m.x;
    vDist = m.y;
    vSide = position.x * (uWidth * 0.5 + 0.75);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uWidth;
  uniform vec2 uDash; // on, period; 0 for a solid line
  varying float vAlpha;
  varying float vDist;
  varying float vSide;
  void main() {
    float a = vAlpha * uOpacity * clamp(uWidth * 0.5 + 0.5 - abs(vSide), 0.0, 1.0);
    if (uDash.y > 0.0 && mod(vDist, uDash.y) > uDash.x) discard;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

const STRIDE = 5;

/**
 * Polyline with a constant width in pixels, per-point opacity, and dashes. Points live in one interleaved buffer:
 * x, y, z, opacity, distance. Segment i reads points i and i + 1, so appending needs no duplicate data.
 */
export class ScreenLine extends THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;

  constructor(capacity: number, o: { color: string; width?: number; opacity?: number; dash?: [number, number]; depthTest?: boolean }) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(quad, 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    const data = new Float32Array(capacity * STRIDE);
    const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
    buffer.setUsage(THREE.DynamicDrawUsage);
    const at = (size: number, offset: number) => new THREE.InterleavedBufferAttribute(buffer, size, offset);
    g.setAttribute("aStart", at(3, 0));
    g.setAttribute("aA", at(2, 3));
    g.setAttribute("aEnd", at(3, STRIDE));
    g.setAttribute("aB", at(2, STRIDE + 3));
    g.instanceCount = 0;
    super(
      g,
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        depthTest: o.depthTest ?? true,
        side: THREE.DoubleSide,
        uniforms: {
          uSize: { value: new THREE.Vector2(1, 1) },
          uWidth: { value: o.width ?? 1.5 },
          uColor: { value: new THREE.Color(o.color) },
          uOpacity: { value: o.opacity ?? 1 },
          uDash: { value: new THREE.Vector2(...(o.dash ?? [0, 0])) },
        },
      }),
    );
    this.data = data;
    this.buffer = buffer;
    this.frustumCulled = false;
  }

  set(i: number, x: number, y: number, z: number, alpha = 1, dist = 0): void {
    const d = this.data;
    const k = i * STRIDE;
    d[k] = x;
    d[k + 1] = y;
    d[k + 2] = z;
    d[k + 3] = alpha;
    d[k + 4] = dist;
  }

  /** Upload the first n points and draw them. */
  commit(n: number): void {
    this.geometry.instanceCount = Math.max(0, n - 1);
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, n * STRIDE);
    this.buffer.needsUpdate = true;
  }

  resize(w: number, h: number): void {
    (this.material.uniforms.uSize.value as THREE.Vector2).set(w, h);
  }

  setColor(c: THREE.ColorRepresentation): void {
    (this.material.uniforms.uColor.value as THREE.Color).set(c);
  }

  set opacity(v: number) {
    this.material.uniforms.uOpacity.value = v;
  }

  setDash(on: number, period: number): void {
    (this.material.uniforms.uDash.value as THREE.Vector2).set(on, period);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Fill a line from a list of points given as [x, y, z] arrays. */
export function setPoints(line: ScreenLine, pts: ArrayLike<number>[], alpha = 1): void {
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i) dist += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]);
    line.set(i, p[0], p[1], p[2], alpha, dist);
  }
  line.commit(pts.length);
}
