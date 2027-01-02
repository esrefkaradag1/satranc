import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Square } from 'chess.js';
import { ALL_PIECES, smooth, trSan, type Arc, type PieceKind, type StoryPiece } from './storyGame';
import { at, buildKnight, buildPiece, buildSwarm, buildTraces, buildTree, FLOOR_Y } from './sceneGeometry';
import {
  COPPER,
  dissolveKnight,
  ROOM,
  scanPiece,
  scanSheetMaterial,
  swarmMaterial,
  traceMaterial,
  treeLineMaterial,
  treeTipMaterial,
} from './sceneShaders';

const FOV = 30;
const KNIGHT_SCALE = 5;
const damp = THREE.MathUtils.damp;

export type SceneProps = {
  /** Kaydırma konumu (bölüm cinsinden, kesirli). */
  progress: React.RefObject<number>;
  chapter: number;
  pieces: StoryPiece[];
  arcs: Arc[];
  danger: Square[];
  selected: Square | null;
  targets: Square[];
  onSquare?: (sq: Square) => void;
  screens: string[];
  activeScreen: number;
  onScreen: (i: number) => void;
  active: boolean;
  onReady: () => void;
};

/** Bütün parçaların okuduğu yumuşatılmış kaydırma değeri ve ortak gölgelendirici değişkenleri. */
type Flow = {
  f: number;
  u: {
    time: { value: number };
    cut: { value: number };
    fly: { value: number };
    fade: { value: number };
    size: { value: number };
    knight: { value: THREE.Matrix4 };
    reveal: { value: number };
    erase: { value: number };
    build: { value: number };
    power: { value: number };
    grow: { value: number };
    show: { value: number };
    tip: { value: number };
    sheet: { value: number };
  };
};
const makeFlow = (): Flow => ({
  f: 0,
  u: {
    time: { value: 0 },
    cut: { value: 0 },
    fly: { value: 0 },
    fade: { value: 0 },
    size: { value: 60 },
    knight: { value: new THREE.Matrix4() },
    reveal: { value: 0 },
    erase: { value: -6 },
    build: { value: -6 },
    power: { value: 1 },
    grow: { value: 0 },
    show: { value: 0 },
    tip: { value: 60 },
    sheet: { value: 0 },
  },
});

function Director({ flow, progress }: { flow: Flow } & Pick<SceneProps, 'progress'>) {
  const { size, gl } = useThree();
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const { u } = flow;
    const f = (flow.f = damp(flow.f, progress.current ?? 0, 9, dt));
    u.time.value += dt;
    u.cut.value = smooth(f, 0.06, 0.46);
    u.fly.value = smooth(f, 0.24, 0.74);
    u.fade.value = smooth(f, 0.7, 0.92);
    u.reveal.value = smooth(f, 0.58, 0.86);
    u.erase.value = THREE.MathUtils.lerp(-4.6, 4.6, smooth(f, 2.5, 2.74));
    u.build.value = THREE.MathUtils.lerp(-4.6, 4.6, smooth(f, 2.79, 2.98));
    u.sheet.value = Math.max(smooth(f, 2.47, 2.52) * (1 - smooth(f, 2.72, 2.76)), smooth(f, 2.78, 2.82) * (1 - smooth(f, 2.96, 3.02)));
    u.grow.value = 0.45 + smooth(f, 1.62, 1.96) * 0.56;
    u.show.value = smooth(f, 1.55, 1.7) * (1 - smooth(f, 2.34, 2.5));
    u.power.value = 1 + smooth(f, 4.3, 4.8) * 1.2;
    const px = size.height * gl.getPixelRatio();
    u.size.value = px * 0.085;
    u.tip.value = px * 0.12;
  });
  return null;
}

/* ── Açılıştaki at ve noktalar ───────────────────────────── */
function HeroKnight({ flow, pieceGeos }: { flow: Flow; pieceGeos: Record<PieceKind, THREE.BufferGeometry> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const cloud = useRef<THREE.Points>(null);
  const small = useThree((s) => s.size.width < 960);
  const geo = useMemo(() => buildKnight(small ? 0.0115 : 0.0085), [small]);
  const swarm = useMemo(() => buildSwarm(geo, pieceGeos, small ? 11000 : 26000), [geo, pieceGeos, small]);
  const { solid, dust } = useMemo(() => {
    const { u } = flow;
    return {
      solid: dissolveKnight(
        new THREE.MeshPhysicalMaterial({ color: '#f3ead6', roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.3, side: THREE.DoubleSide }),
        { uCut: u.cut },
      ),
      dust: swarmMaterial({ uCut: u.cut, uFly: u.fly, uFade: u.fade, uTime: u.time, uSize: u.size, uKnight: u.knight }),
    };
  }, [flow]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => swarm.dispose(), [swarm]);
  useEffect(
    () => () => {
      solid.dispose();
      dust.dispose();
    },
    [solid, dust],
  );
  const turn = useRef(0);
  useFrame(({ pointer }, raw) => {
    const m = mesh.current;
    if (!m || !cloud.current) return;
    const { u } = flow;
    turn.current = damp(turn.current, pointer.x * 0.22, 2.5, Math.min(raw, 0.05));
    m.rotation.y = Math.PI - 0.12 + turn.current + Math.sin(u.time.value * 0.35) * 0.06;
    m.updateMatrixWorld();
    u.knight.value.copy(m.matrixWorld);
    m.visible = u.cut.value < 0.995;
    m.castShadow = u.cut.value < 0.5;
    cloud.current.visible = u.fade.value < 0.995;
  });
  return (
    <>
      <mesh ref={mesh} geometry={geo} material={solid} scale={KNIGHT_SCALE} castShadow receiveShadow />
      <points ref={cloud} geometry={swarm} material={dust} frustumCulled={false} />
    </>
  );
}

/* ── Taşlar ─────────────────────────────────────────────── */
function Pieces({ flow, geos, pieces, onSquare }: { flow: Flow; geos: Record<PieceKind, THREE.BufferGeometry> } & Pick<SceneProps, 'pieces' | 'onSquare'>) {
  const mats = useMemo(() => {
    const u = { uReveal: flow.u.reveal, uErase: flow.u.erase, uBuild: flow.u.build };
    return {
      white: scanPiece(new THREE.MeshPhysicalMaterial({ color: '#f3ead6', roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.28 }), u),
      black: scanPiece(new THREE.MeshPhysicalMaterial({ color: '#1d1a17', roughness: 0.3, metalness: 0.25, clearcoat: 0.9, clearcoatRoughness: 0.2 }), u),
    };
  }, [flow]);
  useEffect(
    () => () => {
      mats.white.dispose();
      mats.black.dispose();
    },
    [mats],
  );
  const refs = useRef<Record<string, THREE.Mesh | null>>({});
  const live = useMemo(() => new Map(pieces.map((p) => [p.id, p])), [pieces]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const { reveal, erase, build } = flow.u;
    const hidden = erase.value > 4 && build.value < -4;
    for (const base of ALL_PIECES) {
      const m = refs.current[base.id];
      if (!m) continue;
      const p = live.get(base.id);
      const scale = hidden ? (p ? 1 : 0) : damp(m.scale.x, p ? 1 : 0, 9, dt);
      m.scale.setScalar(scale);
      if (p) {
        const [x, z] = at(p.square);
        if (hidden || !m.userData.placed) {
          m.position.set(x, 0, z);
          m.userData.placed = true;
        }
        m.position.x = damp(m.position.x, x, 7, dt);
        m.position.z = damp(m.position.z, z, 7, dt);
        m.position.y = Math.min(0.75, Math.hypot(m.position.x - x, m.position.z - z) * 0.55);
      }
      m.visible = scale > 0.02 && reveal.value > 0.001;
      m.castShadow = reveal.value > 0.6 && (m.position.x > erase.value || m.position.x < build.value);
    }
  });

  return (
    <>
      {ALL_PIECES.map((p) => (
        <mesh
          key={p.id}
          ref={(m) => {
            refs.current[p.id] = m;
          }}
          geometry={geos[p.kind]}
          material={p.white ? mats.white : mats.black}
          rotation-y={p.white ? 0 : Math.PI}
          receiveShadow
          onClick={
            onSquare
              ? (e: ThreeEvent<MouseEvent>) => {
                  const cur = live.get(p.id);
                  if (!cur) return;
                  e.stopPropagation();
                  onSquare(cur.square);
                }
              : undefined
          }
        />
      ))}
    </>
  );
}

/* ── Tahta: devre kartının üstündeki çip ─────────────────── */
function Board({ flow, danger, selected, targets, onSquare }: { flow: Flow } & Pick<SceneProps, 'danger' | 'selected' | 'targets' | 'onSquare'>) {
  const squares = useRef<THREE.InstancedMesh>(null);
  const pins = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = squares.current!;
    const m = new THREE.Matrix4();
    const light = new THREE.Color('#e6dcc0');
    const dark = new THREE.Color('#14553c');
    for (let i = 0; i < 64; i++) {
      const x = i % 8;
      const z = Math.floor(i / 8);
      mesh.setMatrixAt(i, m.makeTranslation(x - 3.5, -0.05, z - 3.5));
      mesh.setColorAt(i, (x + z) % 2 === 0 ? light : dark);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    for (let i = 0; i < 68; i++) {
      const side = Math.floor(i / 17);
      const lane = ((i % 17) - 8) * 0.47;
      const [x, z] = [[4.38, lane], [-lane, 4.38], [-4.38, -lane], [lane, -4.38]][side];
      m.makeRotationY((-side * Math.PI) / 2).setPosition(x, -0.3, z);
      pins.current!.setMatrixAt(i, m);
    }
    pins.current!.instanceMatrix.needsUpdate = true;
  }, []);
  const traces = useMemo(() => buildTraces(), []);
  const wire = useMemo(() => traceMaterial({ uTime: flow.u.time, uPower: flow.u.power }), [flow]);
  useEffect(
    () => () => {
      traces.lines.dispose();
      traces.vias.dispose();
      wire.dispose();
    },
    [traces, wire],
  );
  const mark = (sq: Square, color: string, key: string) => {
    const [x, z] = at(sq);
    return (
      <mesh key={key} position={[x, 0.006, z]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color={color} transparent opacity={0.85} toneMapped={false} />
      </mesh>
    );
  };
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, FLOOR_Y - 0.01, 0]} receiveShadow>
        <circleGeometry args={[46, 64]} />
        <meshStandardMaterial color="#0c2f22" roughness={0.9} />
      </mesh>
      <mesh geometry={traces.lines} material={wire} position-y={FLOOR_Y + 0.006} frustumCulled={false} />
      <mesh geometry={traces.vias} position-y={FLOOR_Y + 0.008}>
        <meshStandardMaterial color="#c9803f" metalness={0.9} roughness={0.35} />
      </mesh>
      <mesh position={[0, -0.24, 0]} castShadow receiveShadow>
        <boxGeometry args={[8.5, 0.37, 8.5]} />
        <meshStandardMaterial color="#12110f" roughness={0.42} metalness={0.3} />
      </mesh>
      <instancedMesh ref={pins} args={[undefined, undefined, 68]} castShadow>
        <boxGeometry args={[0.34, 0.24, 0.2]} />
        <meshStandardMaterial color="#e0a052" metalness={1} roughness={0.28} />
      </instancedMesh>
      <instancedMesh
        ref={squares}
        args={[undefined, undefined, 64]}
        receiveShadow
        onClick={
          onSquare
            ? (e: ThreeEvent<MouseEvent>) => {
                if (e.instanceId == null) return;
                e.stopPropagation();
                onSquare(`${String.fromCharCode(97 + (e.instanceId % 8))}${8 - Math.floor(e.instanceId / 8)}` as Square);
              }
            : undefined
        }
      >
        <boxGeometry args={[0.985, 0.1, 0.985]} />
        <meshStandardMaterial roughness={0.46} />
      </instancedMesh>
      {danger.map((sq) => mark(sq, '#ff5347', `d${sq}`))}
      {selected ? mark(selected, COPPER, 'sel') : null}
      {targets.map((sq) => {
        const [x, z] = at(sq);
        return (
          <mesh key={`t${sq}`} position={[x, 0.012, z]} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.17, 24]} />
            <meshBasicMaterial color={COPPER} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Antrenörün çizdiği ok. */
function ArcLine({ arc, delay }: { arc: Arc; delay: number }) {
  const tip = useRef<THREE.Mesh>(null);
  const t = useRef(-delay);
  const { geo, end, quat } = useMemo(() => {
    const [ax, az] = at(arc.from);
    const [bx, bz] = at(arc.to);
    const a = new THREE.Vector3(ax, 1.1, az);
    const b = new THREE.Vector3(bx, arc.label ? 1.15 : 0.24, bz);
    const h = 1.6 + a.distanceTo(b) * 0.32;
    const curve = new THREE.CubicBezierCurve3(a, new THREE.Vector3(ax, h, az), new THREE.Vector3(bx, h, bz), b);
    return {
      geo: new THREE.TubeGeometry(curve, 48, 0.055, 10, false),
      end: b,
      quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(1)),
    };
  }, [arc.from, arc.to, arc.label]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame((_, dt) => {
    t.current += Math.min(dt, 0.05) * 1.5;
    const k = 1 - Math.pow(1 - Math.min(1, Math.max(0, t.current)), 4);
    geo.setDrawRange(0, Math.floor((geo.index!.count * k) / 60) * 60);
    if (tip.current) tip.current.visible = k > 0.98;
  });
  return (
    <group>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color={COPPER} emissive={COPPER} emissiveIntensity={0.7} roughness={0.4} />
      </mesh>
      <mesh ref={tip} position={[end.x, end.y - 0.08, end.z]} quaternion={quat} visible={false}>
        <coneGeometry args={[0.15, 0.3, 20]} />
        <meshStandardMaterial color={COPPER} emissive={COPPER} emissiveIntensity={0.7} roughness={0.4} />
      </mesh>
      {arc.label ? (
        <Html position={[end.x, end.y + 0.75, end.z]} center zIndexRange={[2, 0]} style={{ pointerEvents: 'none' }}>
          <span className="hx-tag" aria-hidden>{arc.label}</span>
        </Html>
      ) : null}
    </group>
  );
}

/* ── Hamle ağacı ─────────────────────────────────────────── */
const TREE_TAG: Record<string, string> = { Kd8: '+1,83', b5: '+3,13' };

function MoveTree({ flow, labels }: { flow: Flow; labels: boolean }) {
  const group = useRef<THREE.Group>(null);
  const tree = useMemo(() => buildTree(), []);
  const mats = useMemo(() => {
    const { u } = flow;
    const uniforms = { uGrow: u.grow, uShow: u.show, uSize: u.tip };
    const stem = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false });
    return { lines: treeLineMaterial(uniforms), tips: treeTipMaterial(uniforms), best: stem('#ffb469'), bad: stem('#ff5347'), other: stem('#8fa596') };
  }, [flow]);
  useEffect(
    () => () => {
      tree.lines.dispose();
      tree.tips.dispose();
      tree.stems.forEach((s) => s.geo.dispose());
      Object.values(mats).forEach((m) => m.dispose());
    },
    [tree, mats],
  );
  useFrame(() => {
    const { grow, show } = flow.u;
    if (group.current) group.current.visible = show.value > 0.01;
    const k = smooth(grow.value, 0.45, 0.68);
    for (const s of tree.stems) s.geo.setDrawRange(0, Math.floor((s.geo.index!.count * k) / 36) * 36);
    mats.best.opacity = mats.bad.opacity = show.value;
    mats.other.opacity = show.value * 0.6;
  });
  return (
    <group ref={group} visible={false}>
      {tree.stems.map((s, i) => (
        <mesh key={i} geometry={s.geo} material={mats[s.kind]} />
      ))}
      <lineSegments geometry={tree.lines} material={mats.lines} />
      <points geometry={tree.tips} material={mats.tips} />
      {labels
        ? tree.labels.map((l) => (
            <Html key={l.san} position={l.pos} center zIndexRange={[2, 0]} style={{ pointerEvents: 'none' }}>
              <span className={`hx-tag ${l.kind === 'bad' ? 'is-bad' : ''}`} aria-hidden>
                {trSan(l.san)} {TREE_TAG[l.san]}
              </span>
            </Html>
          ))
        : null}
    </group>
  );
}

/* ── Fotoğraf taraması ───────────────────────────────────── */
function ScanSheet({ flow }: { flow: Flow }) {
  const ref = useRef<THREE.Group>(null);
  const mat = useMemo(() => scanSheetMaterial({ uShow: flow.u.sheet }), [flow]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    const { sheet, erase, build } = flow.u;
    if (!ref.current) return;
    ref.current.visible = sheet.value > 0.01;
    ref.current.position.x = build.value > -4.59 ? build.value : erase.value;
  });
  return (
    <group ref={ref} visible={false}>
      <mesh position={[0, 1.7, 0]} rotation-y={Math.PI / 2} material={mat}>
        <planeGeometry args={[9, 3.4]} />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[0.07, 9]} />
        <meshBasicMaterial color="#ffd09a" toneMapped={false} />
      </mesh>
    </group>
  );
}

/* ── Panel ekranları ─────────────────────────────────────── */
const SCREEN_W = 7.6;
const SCREEN_H = (SCREEN_W * 850) / 1360;

function Screens({ flow, screens, activeScreen, onScreen, chapter }: { flow: Flow } & Pick<SceneProps, 'screens' | 'activeScreen' | 'onScreen' | 'chapter'>) {
  const textures = useTexture(screens);
  const gl = useThree((s) => s.gl);
  const refs = useRef<(THREE.Group | null)[]>([]);
  const beams = useRef<(THREE.Mesh | null)[]>([]);
  useLayoutEffect(() => {
    for (const t of textures) {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      t.needsUpdate = true;
    }
  }, [textures, gl]);
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const k = smooth(flow.f, 4.28, 4.92);
    let slot = 0;
    screens.forEach((_s, i) => {
      const g = refs.current[i];
      if (!g) return;
      const on = i === activeScreen;
      const n = on ? 0 : slot++;
      const rise = Math.min(1, Math.max(0, k * 1.5 - (on ? 0 : 0.12 + n * 0.1)));
      const scale = (on ? 1 : 0.225) * Math.max(0.001, rise);
      const x = on ? 0 : (n - 1.5) * 1.96;
      const y = on ? 3.55 : 6.72;
      g.position.x = damp(g.position.x, x * rise, 6, dt);
      g.position.y = damp(g.position.y, y * rise, 6, dt);
      g.position.z = damp(g.position.z, on ? -1.4 : -1.6, 6, dt);
      g.scale.setScalar(damp(g.scale.x, scale, 6, dt));
      g.visible = k > 0.005;
      const b = beams.current[i];
      if (b) {
        // Hat tahtanın arka kenarından ekranın altına uzanır.
        const top = new THREE.Vector3(g.position.x, g.position.y - (SCREEN_H / 2) * g.scale.x, g.position.z);
        const foot = new THREE.Vector3((i - 2) * 1.5, 0, -4);
        const d = top.clone().sub(foot);
        b.position.copy(foot).addScaledVector(d, 0.5);
        b.scale.set(1, d.length(), 1);
        b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
        b.visible = k > 0.1;
      }
    });
  });
  const live = chapter === 5;
  return (
    <>
      {screens.map((s, i) => (
        <React.Fragment key={s}>
          <group
            ref={(g) => {
              refs.current[i] = g;
            }}
            scale={0.001}
            visible={false}
            onClick={
              live
                ? (e: ThreeEvent<MouseEvent>) => {
                    e.stopPropagation();
                    onScreen(i);
                  }
                : undefined
            }
          >
            <mesh position-z={-0.07} castShadow>
              <boxGeometry args={[SCREEN_W + 0.2, SCREEN_H + 0.2, 0.12]} />
              <meshStandardMaterial color={i === activeScreen ? '#e0a052' : '#6b4a2a'} metalness={0.9} roughness={0.32} />
            </mesh>
            <mesh>
              <planeGeometry args={[SCREEN_W, SCREEN_H]} />
              <meshBasicMaterial map={textures[i]} toneMapped={false} />
            </mesh>
          </group>
          <mesh
            ref={(m) => {
              beams.current[i] = m;
            }}
            visible={false}
          >
            <cylinderGeometry args={[i === activeScreen ? 0.05 : 0.022, i === activeScreen ? 0.05 : 0.022, 1, 8]} />
            <meshBasicMaterial color={i === activeScreen ? '#ffb469' : '#8a5a30'} toneMapped={false} />
          </mesh>
        </React.Fragment>
      ))}
    </>
  );
}

/* ── Kamera ve ışık ──────────────────────────────────────── */
/** Bölüm başına: yatay açı, yükseklik açısı (derece), uzaklık çarpanı, bakılan yükseklik. */
const SHOTS: [number, number, number, number][] = [
  [-26, 9, 0.85, 2.5],
  [-22, 37, 0.94, 0.3],
  [20, 17, 1, 2.35],
  [-16, 42, 0.98, 0.3],
  [0, 54, 0.94, 0.3],
  [-11, 9, 0.9, 3.45],
];

function Rig({ flow }: { flow: Flow }) {
  const { camera, size, scene } = useThree();
  const aim = useRef({ px: 0, py: 0, intro: 1 });
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const wide = size.width >= 960;
    // Geniş ekranda sahne sağda, dar ekranda üstte durur.
    cam.setViewOffset(size.width, size.height, wide ? -size.width * (size.width >= 1600 ? 0.225 : 0.205) : 0, wide ? size.height * -0.02 : size.height * 0.22, size.width, size.height);
    return () => cam.clearViewOffset();
  }, [camera, size]);
  useFrame(({ pointer }, raw) => {
    const dt = Math.min(raw, 0.05);
    const f = Math.min(SHOTS.length - 1, Math.max(0, flow.f));
    const i = Math.min(SHOTS.length - 2, Math.floor(f));
    const k = smooth(f - i, 0.12, 0.88);
    const mix = (n: 0 | 1 | 2 | 3) => SHOTS[i][n] + (SHOTS[i + 1][n] - SHOTS[i][n]) * k;
    const c = aim.current;
    c.px = damp(c.px, pointer.x, 2.5, dt);
    c.py = damp(c.py, pointer.y, 2.5, dt);
    c.intro = damp(c.intro, 0, 1.6, dt);
    const aspect = size.width / size.height;
    const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const dist = Math.max(size.width >= 960 ? 19 : 44, (size.width >= 960 ? 11.6 : 6) / (half * aspect)) * (mix(2) + c.intro * 0.3);
    const az = THREE.MathUtils.degToRad(mix(0) + c.px * 5 - c.intro * 34);
    const el = THREE.MathUtils.degToRad(Math.max(4, mix(1) - c.py * 2.5 + c.intro * 8));
    const y = mix(3);
    camera.position.set(Math.sin(az) * Math.cos(el) * dist, y + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
    camera.lookAt(0, y, 0);
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.near = dist + 3;
      fog.far = dist + 24;
    }
  });
  return null;
}

function Studio({ onReady }: Pick<SceneProps, 'onReady'>) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.42;
    onReady();
    return () => {
      scene.environment = null;
      env.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, onReady]);
  return (
    <>
      <color attach="background" args={[ROOM]} />
      <fog attach="fog" args={[ROOM, 22, 46]} />
      <hemisphereLight args={['#f4ead6', '#0d3a28', 0.5]} />
      <directionalLight
        position={[-7, 12, 7]}
        intensity={3.1}
        color="#ffe9c9"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={9}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={5}
      />
      <directionalLight position={[9, 6, -7]} intensity={1.5} color="#ff9a4a" />
    </>
  );
}

const KINDS: PieceKind[] = ['p', 'n', 'b', 'r', 'q', 'k'];

const World: React.FC<SceneProps> = (props) => {
  const flow = useMemo(makeFlow, []);
  const geos = useMemo(() => Object.fromEntries(KINDS.map((k) => [k, buildPiece(k)])) as Record<PieceKind, THREE.BufferGeometry>, []);
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos]);
  return (
    <>
      <Studio onReady={props.onReady} />
      <Director flow={flow} progress={props.progress} />
      <Rig flow={flow} />
      <HeroKnight flow={flow} pieceGeos={geos} />
      <Board flow={flow} danger={props.danger} selected={props.selected} targets={props.targets} onSquare={props.onSquare} />
      <Pieces flow={flow} geos={geos} pieces={props.pieces} onSquare={props.onSquare} />
      {props.arcs.map((a, i) => (
        <ArcLine key={`${props.chapter}-${a.from}${a.to}`} arc={a} delay={0.3 + i * 0.35} />
      ))}
      <MoveTree flow={flow} labels={props.chapter === 2} />
      <ScanSheet flow={flow} />
      {props.chapter >= 3 ? (
        <Suspense fallback={null}>
          <Screens flow={flow} screens={props.screens} activeScreen={props.activeScreen} onScreen={props.onScreen} chapter={props.chapter} />
        </Suspense>
      ) : null}
    </>
  );
};

const HomeScene: React.FC<SceneProps> = (props) => (
  <Canvas
    shadows
    dpr={[1, 1.75]}
    frameloop={props.active ? 'always' : 'never'}
    camera={{ fov: FOV, near: 1, far: 140, position: [-12, 9, 14] }}
    gl={{ antialias: true, powerPreference: 'high-performance' }}
    style={{ cursor: props.onSquare ? 'pointer' : undefined, touchAction: 'pan-y' }}
  >
    <World {...props} />
  </Canvas>
);

export default HomeScene;
