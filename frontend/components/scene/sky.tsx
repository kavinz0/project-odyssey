"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Quality } from "@/lib/settings";
import { view } from "./view";

const R = 6_378_137;

const vertexShader = /* glsl */ `
  varying vec3 vRay;
  uniform mat4 uInvViewProj; // rotation only, so the ray is a direction in inertial axes
  void main() {
    vec4 p = uInvViewProj * vec4(position.xy, 1.0, 1.0);
    vRay = p.xyz / p.w;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Earth and atmosphere in one full-screen pass. Lengths are in Earth radii.
 * The surface is an exact sphere found by ray intersection, so the limb has no facets at any zoom.
 * Atmosphere: single scattering, Rayleigh and Mie, exponential density, Chapman approximation for the path to the Sun.
 */
const fragmentShader = /* glsl */ `
  precision highp float;
  varying vec3 vRay;
  uniform vec3 uCam;      // camera from the Earth's centre
  uniform float uC;       // |uCam|^2 - 1, computed in double precision
  uniform vec3 uSun;
  uniform float uTheta;
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform sampler2D uClouds;
  uniform float uDetail;
  uniform float uPixel;   // angular size of a pixel

  const float PI = 3.14159265;
  const vec3 BR = vec3(37.0, 86.1, 211.1);
  const float BM = 21.0;
  const float HR = 0.001333;
  const float HM = 0.000188;
  const float TOP = 1.0157;
  const vec3 SUN = vec3(20.0);

  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { return 0.55 * noise(p) + 0.28 * noise(p * 2.13 + 7.1) + 0.17 * noise(p * 4.31 + 3.7); }

  // Chapman function: slant optical depth relative to one scale height (Schueler's approximation).
  float chapman(float X, float h, float c) {
    float s = sqrt(X + h);
    if (c >= 0.0) return s / (s * c + 1.0) * exp(-h);
    float x0 = sqrt(max(0.0, 1.0 - c * c)) * (X + h);
    float s0 = sqrt(x0);
    return 2.0 * s0 * exp(min(X - x0, 60.0)) - s / (1.0 - s * c) * exp(-h);
  }
  vec3 sunTransmittance(vec3 p) {
    float r = length(p);
    float c = dot(p, uSun) / r;
    if (c < 0.0 && r * sqrt(1.0 - c * c) < 0.9995) return vec3(0.0);
    float dR = HR * chapman(1.0 / HR, max(0.0, (r - 1.0) / HR), c);
    float dM = HM * chapman(1.0 / HM, max(0.0, (r - 1.0) / HM), c);
    return exp(-min(BR * dR + vec3(BM * 1.1 * dM), vec3(60.0)));
  }

  vec2 toUv(vec3 n) { return vec2(atan(n.y, n.x) / (2.0 * PI) + 0.5, asin(clamp(n.z, -1.0, 1.0)) / PI + 0.5); }

  void main() {
    vec3 d = normalize(vRay);
    float b = dot(uCam, d);
    float discTop = b * b - uC + (TOP * TOP - 1.0);
    vec3 color = vec3(0.0);
    float mu = dot(d, uSun);
    // Solar disc, 0.27 degrees radius, with a small glare from the optics.
    vec3 disc = vec3(60.0) * smoothstep(0.0000135, 0.0000095, 1.0 - mu) + vec3(1.0, 0.93, 0.82) * 0.10 * exp(-(1.0 - mu) * 900.0);
    vec3 trans = vec3(1.0);

    if (discTop > 0.0) {
      float sTop = sqrt(discTop);
      float t0 = max(0.0, -b - sTop);
      float t1 = -b + sTop;
      if (t1 > 0.0) {
        float disc0 = b * b - uC;
        bool ground = disc0 > 0.0 && b < 0.0;
        vec3 surface = vec3(0.0);
        float cover = 0.0;
        if (ground) {
          float t = -b - sqrt(disc0);
          t1 = t;
          vec3 n = normalize(uCam + d * t);
          float ct = cos(uTheta), st = sin(uTheta);
          vec3 e = vec3(ct * n.x + st * n.y, -st * n.x + ct * n.y, n.z);
          vec3 sunE = vec3(ct * uSun.x + st * uSun.y, -st * uSun.x + ct * uSun.y, uSun.z);
          vec2 uv = toUv(e);
          // The longitude seam would give a huge derivative and select the smallest mip level.
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          dx.x -= round(dx.x); dy.x -= round(dy.x);
          vec3 day = textureGrad(uDay, uv, dx, dy).rgb;
          float cosV = max(-dot(n, d), 0.02);
          float footprint = t * uPixel / cosV; // size of a pixel on the ground, Earth radii
          float cl = textureGrad(uClouds, uv, dx, dy).r;
          vec3 shift = normalize(e + (sunE - e * dot(e, sunE)) * 0.0016);
          float shadow = textureGrad(uClouds, toUv(shift), dx, dy).r;
          if (uDetail > 0.5) {
            // The map resolves about 10 km. Finer cloud structure is procedural and fades in with proximity.
            float k = 1.0 - smoothstep(0.0006, 0.006, footprint);
            if (k > 0.0) {
              float f = fbm(e * 420.0) - 0.5;
              f += (fbm(e * 1700.0) - 0.5) * 0.6 * (1.0 - smoothstep(0.0001, 0.0009, footprint));
              cl = clamp(cl + f * k * 0.9 * smoothstep(0.03, 0.4, cl) * (1.3 - cl), 0.0, 1.0);
              day *= 1.0 + (fbm(e * 900.0) - 0.5) * 0.25 * k;
            }
          }
          float nl = dot(n, uSun);
          vec3 sunT = sunTransmittance(n * 1.0003);
          vec3 sky = vec3(0.10, 0.16, 0.27) * smoothstep(-0.12, 0.35, nl);
          float water = smoothstep(0.012, 0.05, day.b - day.r) * (1.0 - smoothstep(0.10, 0.22, day.g));
          vec3 albedo = day * mix(1.15, 0.9, water);
          vec3 lit = albedo * (sunT * max(nl, 0.0) * 1.25 * (1.0 - 0.55 * shadow) + sky * 0.5);
          vec3 h = normalize(uSun - d);
          float nh = max(dot(n, h), 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - max(dot(h, uSun), 0.0), 5.0);
          float waves = uDetail > 0.5 ? 0.55 + 0.9 * fbm(e * 240.0) : 1.0;
          float glint = (pow(nh, 260.0) * 4.0 + pow(nh, 50.0) * 0.5) * waves;
          lit += sunT * water * glint * fres * 5.0 * smoothstep(0.0, 0.1, nl) * (1.0 - cl);
          float wrap = clamp((nl + 0.08) / 1.08, 0.0, 1.0);
          vec3 cloud = (sunT * wrap * 1.05 + sky * 0.55) * mix(vec3(0.60, 0.64, 0.70), vec3(0.88, 0.90, 0.92), cl);
          surface = mix(lit, cloud, cl * (0.55 + 0.42 * cl));
          vec3 lights = textureGrad(uNight, uv, dx, dy).rgb;
          lights = pow(lights, vec3(1.35)) * vec3(1.0, 0.78, 0.5) * 1.3;
          surface += lights * smoothstep(0.02, -0.12, nl) * (1.0 - 0.8 * cl);
          // Faint airglow and moonlight keep the night side readable.
          surface += (day * 0.35 + vec3(0.25) * cl) * vec3(0.010, 0.013, 0.022);
          cover = 1.0;
        }
        float ds = (t1 - t0) / float(STEPS);
        vec3 tau = vec3(0.0), sumR = vec3(0.0), sumM = vec3(0.0);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = uCam + d * (t0 + ds * (float(i) + 0.5));
          float hgt = max(length(p) - 1.0, 0.0);
          float rR = exp(-hgt / HR) * ds;
          float rM = exp(-hgt / HM) * ds;
          vec3 dt = BR * rR + vec3(BM * 1.1 * rM);
          vec3 T = exp(-min(tau + dt * 0.5, vec3(60.0))) * sunTransmittance(p);
          sumR += T * rR;
          sumM += T * rM;
          tau += dt;
        }
        float phR = 0.0596831 * (1.0 + mu * mu);
        float g = 0.76;
        float phM = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
        trans = exp(-min(tau, vec3(60.0)));
        color = SUN * (sumR * BR * phR + sumM * BM * phM) * 0.42;
        color += surface * trans * 1.3;
        if (ground) trans = vec3(0.0);
      }
    }
    color += disc * trans;
    gl_FragColor = vec4(color, dot(trans, vec3(0.3333)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
  }
`;

const TEXTURES: Record<Quality, [string, string, string]> = {
  high: ["earth-day-8k", "earth-night-4k", "earth-clouds-8k"],
  balanced: ["earth-day-4k", "earth-night-2k", "earth-clouds-4k"],
  low: ["earth-day-2k", "earth-night-2k", "earth-clouds-2k"],
};

function blank(c: [number, number, number]): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([...c, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/** Full-screen Earth. Textures load in the background; until then the globe is a plain ocean colour. */
export function Earth({ quality }: { quality: Quality }) {
  const gl = useThree((s) => s.gl);
  const ref = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    return g;
  }, []);
  const steps = { high: 16, balanced: 10, low: 6 }[quality];
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        defines: { STEPS: steps },
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.SrcAlphaFactor,
        // The canvas is composited with its alpha, which therefore has to stay 1.
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        uniforms: {
          uInvViewProj: { value: new THREE.Matrix4() },
          uCam: { value: new THREE.Vector3() },
          uC: { value: 0 },
          uSun: { value: view.sun },
          uTheta: { value: 0 },
          uDay: { value: blank([10, 26, 58]) },
          uNight: { value: blank([0, 0, 0]) },
          uClouds: { value: blank([0, 0, 0]) },
          uDetail: { value: quality === "low" ? 0 : 1 },
          uPixel: { value: 0.001 },
        },
      }),
    [steps, quality],
  );

  useEffect(() => {
    let live = true;
    // Bitmaps are decoded outside the main thread, so the page keeps responding while 8 MB of pictures arrive.
    // WebGL cannot flip a bitmap during upload, therefore the loader does it.
    const loader = new THREE.ImageBitmapLoader();
    loader.setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const loaded: THREE.Texture[] = [];
    const aniso = Math.min(quality === "low" ? 2 : 8, gl.capabilities.getMaxAnisotropy());
    // The small pictures come first, so that the Earth is complete early; the chosen size replaces them.
    const sets = quality === "low" ? [TEXTURES.low] : [TEXTURES.low, TEXTURES[quality]];
    (["uDay", "uNight", "uClouds"] as const).forEach((slot, i) => {
      let shown = -1;
      sets.forEach((set, level) => {
        loader.load(`/textures/${set[i]}.webp`, (bitmap) => {
          if (!live || level < shown) return bitmap.close();
          shown = level;
          const t = new THREE.Texture(bitmap);
          t.flipY = false;
          t.needsUpdate = true;
          t.colorSpace = slot === "uClouds" ? THREE.NoColorSpace : THREE.SRGBColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.anisotropy = aniso;
          loaded.push(t);
          const u = material.uniforms[slot];
          (u.value as THREE.Texture).dispose();
          u.value = t;
          view.invalidate();
        });
      });
    });
    return () => {
      live = false;
      loaded.forEach((t) => t.dispose());
      material.dispose();
    };
  }, [material, quality, gl]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(() => {
    const u = ref.current?.material.uniforms;
    if (!u) return;
    const o = view.origin;
    const x = (o[0] + view.cam[0]) / R;
    const y = (o[1] + view.cam[1]) / R;
    const z = (o[2] + view.cam[2]) / R;
    (u.uCam.value as THREE.Vector3).set(x, y, z);
    u.uC.value = x * x + y * y + z * z - 1;
    u.uTheta.value = view.theta;
    u.uPixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(view.camera.fov / 2))) / view.height;
    (u.uInvViewProj.value as THREE.Matrix4)
      .makeRotationFromQuaternion(view.camera.quaternion)
      .multiply(view.camera.projectionMatrixInverse);
  });

  return <mesh ref={ref} geometry={geometry} material={material} frustumCulled={false} renderOrder={1} />;
}

/** Procedural star field: isotropic with a denser band, brightness following the usual magnitude statistics. */
export function Stars({ count }: { count: number }) {
  const points = useMemo(() => {
    let seed = 20260320;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    // North galactic pole, J2000: RA 192.86 deg, Dec 27.13 deg.
    const pole = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - 0.4735, 0);
    pole.set(Math.cos(0.4735) * Math.cos(3.366), Math.cos(0.4735) * Math.sin(3.366), Math.sin(0.4735));
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const u = 2 * rnd() - 1;
      const a = 2 * Math.PI * rnd();
      v.set(Math.sqrt(1 - u * u) * Math.cos(a), Math.sqrt(1 - u * u) * Math.sin(a), u);
      const band = i % 5 < 2;
      if (band) v.addScaledVector(pole, -v.dot(pole) * (0.75 + 0.25 * rnd())).normalize();
      v.toArray(pos, i * 3);
      // Star counts grow about four-fold per magnitude.
      const m = Math.max(0, 6.3 + Math.log(Math.max(1e-6, rnd())) / Math.log(4));
      const flux = 10 ** (-0.4 * (m - 2.2)) * (band ? 0.7 : 1);
      const temp = rnd();
      c.setRGB(1, 0.94 - 0.16 * (1 - temp), 0.86 + 0.28 * (temp - 0.5) * 2);
      const b = Math.min(1, 0.10 + 0.55 * flux);
      col.set([c.r * b, c.g * b, Math.min(1, c.b) * b], i * 3);
      size[i] = Math.min(3.2, 1.1 + 1.5 * Math.sqrt(flux));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({
      vertexColors: true,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      uniforms: { uDpr: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        uniform float uDpr;
        varying vec3 vColor;
        void main() {
          vColor = color;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_PointSize = aSize * uDpr + 0.5;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vColor, smoothstep(1.0, 0.35, r));
          #include <colorspace_fragment>
        }`,
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }, [count]);
  useEffect(
    () => () => {
      points.geometry.dispose();
      points.material.dispose();
    },
    [points],
  );
  const ref = useRef<THREE.Points>(null);
  useFrame(({ gl }) => {
    const m = ref.current?.material as THREE.ShaderMaterial | undefined;
    if (m) m.uniforms.uDpr.value = gl.getPixelRatio();
  });
  return <primitive ref={ref} object={points} renderOrder={0} />;
}
