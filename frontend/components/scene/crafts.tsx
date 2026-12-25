"use client";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useScene, type CraftId } from "@/lib/scene-store";
import type { Quality } from "@/lib/settings";
import { materials } from "./craft/materials";
import { buildChaser, buildTarget, PODS } from "./craft/models";
import { view } from "./view";

// Geometry is built once and kept for the lifetime of the page.
let parts: Record<CraftId, ReturnType<typeof buildTarget>> | null = null;
const getParts = () => (parts ??= { target: buildTarget(), chaser: buildChaser() });

/** Middle of a part in body axes, for the camera. Null if the vehicle has no such part. */
export function partCentre(craft: CraftId, part: string): THREE.Vector3 | null {
  const box = new THREE.Box3();
  for (const p of getParts()[craft]) {
    if (p.part !== part) continue;
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}

/** Body axes: x along the docking port. Lengths reach out of the hull. */
const AXES = [
  { dir: [1, 0, 0], color: "#f3f6fc" },
  { dir: [0, 1, 0], color: "#40c6b0" },
  { dir: [0, 0, 1], color: "#e6d36a" },
] as const;
function BodyAxes({ size }: { size: number }) {
  const on = useScene((s) => s.layers.body);
  const geo = useMemo(() => ({ rod: new THREE.CylinderGeometry(0.045, 0.045, 1, 10).translate(0, 0.5, 0), tip: new THREE.ConeGeometry(0.16, 0.5, 14) }), []);
  const list = useMemo(
    () => AXES.map((a) => ({ q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...a.dir)), m: new THREE.MeshBasicMaterial({ color: a.color, depthTest: false, transparent: true, opacity: 0.95 }) })),
    [],
  );
  useEffect(
    () => () => {
      geo.rod.dispose();
      geo.tip.dispose();
      list.forEach((a) => a.m.dispose());
    },
    [geo, list],
  );
  return list.map((a, i) => (
    <group key={i} quaternion={a.q} visible={on}>
      <mesh geometry={geo.rod} material={a.m} scale={[1, size, 1]} renderOrder={5} raycast={() => null} />
      <mesh geometry={geo.tip} material={a.m} position={[0, size, 0]} renderOrder={5} raycast={() => null} />
    </group>
  ));
}

const HIGHLIGHT = new THREE.Color("#2a6fc4");
/** Beyond this the model is smaller than a few pixels and only its marker is drawn. */
const FAR = 6000;

function Craft({ id }: { id: CraftId }) {
  const group = useRef<THREE.Group>(null);
  const mats = materials();
  const list = getParts()[id];
  const hover = useScene((s) => (s.hover?.craft === id ? s.hover.part : null));
  const picked = useScene((s) => (s.selection?.craft === id ? s.selection.part : null));
  const down = useRef([0, 0]);

  // Highlighted parts get a private copy of their material; the shared one must not change.
  const lit = useMemo(() => new Map<string, THREE.MeshStandardMaterial>(), []);
  useEffect(() => () => lit.forEach((m) => m.dispose()), [lit]);
  const highlight = (name: keyof typeof mats) => {
    let m = lit.get(name);
    if (!m) {
      m = mats[name].clone();
      m.emissive = HIGHLIGHT;
      m.emissiveMap = null;
      m.emissiveIntensity = 0.55;
      lit.set(name, m);
    }
    return m;
  };

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const s = view.sample;
    const p = id === "target" ? null : s.rel;
    const dx = (p ? p[0] : 0) - view.cam[0];
    const dy = (p ? p[1] : 0) - view.cam[1];
    const dz = (p ? p[2] : 0) - view.cam[2];
    const near = dx * dx + dy * dy + dz * dz < FAR * FAR;
    const hidden = id === "chaser" && useScene.getState().mode === "dockcam";
    g.visible = s.valid && near && !hidden && (id === "target" ? s.hasChaser || s.valid : s.hasChaser);
    if (!g.visible) return;
    if (p) g.position.set(p[0], p[1], p[2]);
    const q = id === "target" ? s.qTarget : s.qChaser;
    g.quaternion.set(q[0], q[1], q[2], q[3]);
  });

  const setHover = (part: string | null) => {
    const cur = useScene.getState().hover;
    if (cur?.craft === id && cur.part === part) return;
    if (!part && cur?.craft !== id) return;
    useScene.setState({ hover: part ? { craft: id, part } : null });
    document.body.style.cursor = part ? "pointer" : "";
  };

  return (
    <group
      ref={group}
      onPointerDown={(e: ThreeEvent<PointerEvent>) => (down.current = [e.clientX, e.clientY])}
      onPointerOut={() => setHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) > 4) return;
        e.stopPropagation();
        useScene.getState().select({ craft: id, part: String(e.object.userData.part) });
      }}
    >
      {list.map((p) => (
        <mesh
          key={p.part + p.material}
          geometry={p.geometry}
          material={p.part === picked || p.part === hover ? highlight(p.material) : mats[p.material]}
          userData={{ part: p.part }}
          castShadow
          receiveShadow
          onPointerMove={(e: ThreeEvent<PointerEvent>) => {
            if (e.buttons) return;
            e.stopPropagation();
            setHover(p.part);
          }}
        />
      ))}
      <BodyAxes size={id === "target" ? 10 : 5.5} />
      {id === "chaser" && <Plumes />}
    </group>
  );
}

const plumeMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uPower: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        vY = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower; varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        float rim = abs(dot(normalize(vN), normalize(vV)));
        float a = pow(vY, 2.2) * rim * uPower;
        gl_FragColor = vec4(mix(vec3(0.55, 0.72, 1.0), vec3(1.0), vY * vY) * a, a);
        #include <colorspace_fragment>
      }`,
  });

/** Thruster plumes. A nozzle lights only when the recorded thrust acceleration has a component against its exhaust. */
function Plumes() {
  const { gl } = useThree();
  const nozzles = useMemo(
    () => PODS.flatMap((p) => p.out.map((d) => ({ d: new THREE.Vector3(...d), at: new THREE.Vector3(...p.at) }))),
    [],
  );
  const geometry = useMemo(() => new THREE.CylinderGeometry(0.05, 0.3, 1.5, 20, 1, true).translate(0, -0.75, 0), []);
  const mats = useMemo(() => nozzles.map(plumeMaterial), [nozzles]);
  useEffect(
    () => () => {
      geometry.dispose();
      mats.forEach((m) => m.dispose());
    },
    [geometry, mats, gl],
  );
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const tmp = useMemo(() => ({ v: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  useFrame(() => {
    const s = view.sample;
    const pb = useScene.getState().source;
    const c = pb.config?.chaser;
    const mass = pb.history.at("mass", s.index);
    const max = c && mass > 0 ? c.max_thrust_n / mass : 0.065;
    // LVLH to ECI to body
    tmp.v.set(s.acc[0], s.acc[1], s.acc[2]).applyQuaternion(view.lvlh);
    tmp.q.set(s.qChaser[0], s.qChaser[1], s.qChaser[2], s.qChaser[3]).invert();
    tmp.v.applyQuaternion(tmp.q).divideScalar(max);
    nozzles.forEach((n, i) => {
      const m = refs.current[i];
      if (!m) return;
      const p = Math.max(0, -tmp.v.dot(n.d));
      m.visible = p > 0.015;
      if (!m.visible) return;
      const k = Math.min(1, Math.sqrt(p));
      mats[i].uniforms.uPower.value = 0.25 + 0.9 * k;
      m.scale.set(0.7 + 0.3 * k, 0.25 + 0.75 * k, 0.7 + 0.3 * k);
    });
  });
  return (
    <>
      {nozzles.map((n, i) => (
        <mesh
          key={i}
          ref={(m) => {
            refs.current[i] = m;
          }}
          geometry={geometry}
          material={mats[i]}
          visible={false}
          position={n.at.clone().addScaledVector(n.d, 0.27)}
          quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), n.d)}
          raycast={() => null}
        />
      ))}
    </>
  );
}

/** Reflections: black space, a bright Earth on the nadir side, drawn once in LVLH axes and turned with the orbit. */
function environment(gl: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: "varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        float down = -d.x; // x is radial, so the Earth fills the -x side up to 20 degrees below the horizon
        vec3 earth = mix(vec3(0.30, 0.46, 0.72), vec3(0.62, 0.68, 0.74), smoothstep(0.4, 1.0, down));
        vec3 c = mix(vec3(0.012, 0.014, 0.02), earth * 0.75, smoothstep(0.33, 0.38, down));
        c += vec3(0.25, 0.42, 0.8) * exp(-pow((down - 0.345) / 0.03, 2.0)) * 0.6;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const g = new THREE.SphereGeometry(10, 48, 32);
  scene.add(new THREE.Mesh(g, mat));
  const pmrem = new THREE.PMREMGenerator(gl);
  const rt = pmrem.fromScene(scene, 0.01, 0.1, 100);
  pmrem.dispose();
  g.dispose();
  mat.dispose();
  return rt.texture;
}

export function Lighting({ scene, quality }: { scene: THREE.Scene; quality: Quality }) {
  const gl = useThree((s) => s.gl);
  const sun = useRef<THREE.DirectionalLight>(null);
  const fill = useRef<THREE.DirectionalLight>(null);
  const work = useRef<THREE.DirectionalLight>(null);
  const tmp = useMemo(() => ({ v: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  useEffect(() => {
    const env = environment(gl);
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, scene]);

  useFrame(() => {
    const L = sun.current;
    const F = fill.current;
    if (!L || !F) return;
    const s = view.sample;
    const lit = s.sunlit;
    const o = view.origin;
    const r = Math.hypot(o[0], o[1], o[2]) || 1;
    // How much of the ground below is in daylight.
    const day = Math.min(1, Math.max(0, ((o[0] * view.sun.x + o[1] * view.sun.y + o[2] * view.sun.z) / r + 0.25) / 0.9));
    L.intensity = 4.2 * lit;
    F.intensity = 0.15 + 0.55 * day;
    scene.environmentIntensity = 0.16 + 0.8 * day;
    scene.environmentRotation.setFromQuaternion(view.lvlh);
    // The shadow box follows whichever craft is closer to the camera.
    const d2 = (p: ArrayLike<number>) => (p[0] - view.cam[0]) ** 2 + (p[1] - view.cam[1]) ** 2 + (p[2] - view.cam[2]) ** 2;
    const near = Math.hypot(s.rel[0], s.rel[1], s.rel[2]) < 26;
    if (near) tmp.v.set(s.rel[0] / 2, s.rel[1] / 2, s.rel[2] / 2);
    else if (s.hasChaser && d2(s.rel) < d2([0, 0, 0])) tmp.v.set(s.rel[0], s.rel[1], s.rel[2]);
    else tmp.v.set(0, 0, 0);
    L.target.position.copy(tmp.v);
    L.position.copy(tmp.v).addScaledVector(view.sun, 60);
    L.target.updateMatrixWorld();
    L.castShadow = quality !== "low" && view.distance < 400;
    F.position.set(-o[0] / r, -o[1] / r, -o[2] / r);
    // In the Earth's shadow a weak lamp at the camera keeps the spacecraft readable, as work lights do.
    const W = work.current;
    if (W) {
      W.intensity = 1.5 * (1 - lit);
      W.position.copy(tmp.v.set(0, 0.35, 1).applyQuaternion(view.camera.quaternion));
    }
  });

  const size = quality === "high" ? 2048 : 1024;
  return (
    <>
      <directionalLight
        key={size}
        ref={sun}
        color="#fff6ea"
        shadow-mapSize={[size, size]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      >
        <orthographicCamera attach="shadow-camera" args={[-19, 19, 19, -19, 10, 120]} />
      </directionalLight>
      <directionalLight ref={fill} color="#8fb4e8" />
      <directionalLight ref={work} color="#e4ecf7" intensity={0} />
    </>
  );
}

export function Crafts() {
  return (
    <>
      <Craft id="target" />
      <Craft id="chaser" />
    </>
  );
}
