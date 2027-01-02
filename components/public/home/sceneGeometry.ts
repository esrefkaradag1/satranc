import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { ALL_PIECES, BRANCHES, type PieceKind } from './storyGame';

export const at = (sq: string): [number, number] => [sq.charCodeAt(0) - 97 - 3.5, 3.5 - (Number(sq[1]) - 1)];

/** Her açılışta aynı görüntü çıksın diye sabit tohumlu rastgelelik. */
export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/* ── Taşlar ─────────────────────────────────────────────── */
type P = [number, number];
const FOOT: P[] = [[0, 0], [0.37, 0], [0.385, 0.03], [0.385, 0.09], [0.35, 0.13], [0.33, 0.15], [0.335, 0.19], [0.29, 0.24]];
const PROFILES: Record<Exclude<PieceKind, 'n'>, P[]> = {
  p: [...FOOT, [0.2, 0.32], [0.14, 0.46], [0.115, 0.6], [0.2, 0.64], [0.2, 0.67], [0.12, 0.7], [0.17, 0.75], [0.2, 0.83], [0.19, 0.91], [0.13, 0.98], [0, 1.01]],
  r: [...FOOT, [0.23, 0.32], [0.2, 0.5], [0.19, 0.78], [0.26, 0.86], [0.29, 0.88], [0.29, 1.0], [0.2, 1.0], [0.2, 0.95], [0, 0.95]],
  b: [...FOOT, [0.2, 0.33], [0.13, 0.55], [0.11, 0.8], [0.21, 0.85], [0.21, 0.88], [0.12, 0.92], [0.18, 1.0], [0.2, 1.09], [0.17, 1.2], [0.08, 1.33], [0.05, 1.36], [0.065, 1.4], [0.04, 1.45], [0, 1.46]],
  q: [...FOOT, [0.22, 0.34], [0.14, 0.6], [0.12, 0.98], [0.23, 1.03], [0.23, 1.06], [0.13, 1.1], [0.17, 1.25], [0.25, 1.45], [0.2, 1.46], [0.12, 1.5], [0.06, 1.53], [0.08, 1.58], [0.06, 1.63], [0, 1.65]],
  k: [...FOOT, [0.23, 0.34], [0.15, 0.62], [0.13, 1.06], [0.24, 1.11], [0.24, 1.14], [0.14, 1.18], [0.17, 1.32], [0.23, 1.52], [0.21, 1.55], [0.1, 1.6], [0, 1.62]],
};

const plain = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(plain))!;
const lathe = (pts: P[], seg = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

function ring(count: number, radius: number, make: () => THREE.BufferGeometry, y: number) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return make().rotateY(-a).translate(Math.cos(a) * radius, y, Math.sin(a) * radius);
  });
}

function knightOutline(): THREE.Vector2[] {
  const s = new THREE.Shape();
  s.moveTo(-0.29, 0);
  s.bezierCurveTo(-0.42, 0.24, -0.44, 0.72, -0.15, 0.97);
  s.quadraticCurveTo(-0.14, 1.08, -0.1, 1.16);
  s.quadraticCurveTo(-0.03, 1.1, 0.02, 1.0);
  s.bezierCurveTo(0.13, 0.96, 0.21, 0.88, 0.27, 0.77);
  s.bezierCurveTo(0.33, 0.67, 0.42, 0.6, 0.465, 0.53);
  s.bezierCurveTo(0.5, 0.47, 0.47, 0.4, 0.41, 0.39);
  s.bezierCurveTo(0.38, 0.35, 0.32, 0.34, 0.285, 0.375);
  s.bezierCurveTo(0.22, 0.43, 0.14, 0.47, 0.065, 0.45);
  s.bezierCurveTo(0.05, 0.34, 0.22, 0.24, 0.27, 0);
  s.closePath();
  return s.getPoints(22);
}

const bump = (x: number, y: number, cx: number, cy: number, r: number) => {
  const d = Math.hypot(x - cx, y - cy) / r;
  return d >= 1 ? 0 : (1 - d * d) ** 2;
};
const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number): [number, number, number] => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return [Math.hypot(x - ax - t * dx, y - ay - t * dy), ax + t * dx, ay + t * dy];
};

/** Siluetten şişirilip yele, göz, ağız ve çene işlenmiş at başı. `step` küçüldükçe ayrıntı artar. */
function knightHead(step: number): THREE.BufferGeometry {
  const line = knightOutline();
  const nx = Math.ceil(1.04 / step);
  const ny = Math.ceil(1.24 / step);
  const x0 = -0.5;
  const y0 = -0.03;
  const count = (nx + 1) * (ny + 1);
  const inside = new Uint8Array(count);
  const px = new Float32Array(count);
  const py = new Float32Array(count);
  let z = new Float32Array(count);
  const back = new Float32Array(count);
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const n = j * (nx + 1) + i;
      const x = x0 + i * step;
      const y = y0 + j * step;
      let best = 9;
      let bx = x;
      let by = y;
      let hit = false;
      let bd = 9;
      for (let k = 0, m = line.length - 1; k < line.length; m = k++) {
        const a = line[k];
        const b = line[m];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
        const [d, qx, qy] = segDist(x, y, a.x, a.y, b.x, b.y);
        if (d < best) [best, bx, by] = [d, qx, qy];
        if (a.x < -0.12 && a.y > 0.06 && d < bd) bd = d;
      }
      inside[n] = hit ? 1 : 0;
      px[n] = hit ? x : bx;
      py[n] = hit ? y : by;
      back[n] = bd;
      const w = THREE.MathUtils.lerp(0.25, 0.155, THREE.MathUtils.smoothstep(y, 0, 0.75)) * (1 - 0.3 * THREE.MathUtils.smoothstep(x, 0.12, 0.45));
      const t = Math.min(1, best / 0.16);
      z[n] = hit ? w * Math.sqrt(1 - (1 - t) ** 2) : 0;
    }
  }
  const passes = step < 0.015 ? 7 : 1;
  for (let p = 0; p < passes; p++) {
    const next = z.slice();
    for (let n = nx + 2; n < count - nx - 2; n++) {
      if (inside[n] && inside[n - 1] && inside[n + 1] && inside[n - nx - 1] && inside[n + nx + 1]) {
        next[n] = z[n] * 0.4 + (z[n - 1] + z[n + 1] + z[n - nx - 1] + z[n + nx + 1]) * 0.15;
      }
    }
    z = next;
  }
  const smoothstep = THREE.MathUtils.smoothstep;
  for (let n = 0; n < count; n++) {
    if (!inside[n]) continue;
    const x = px[n];
    const y = py[n];
    const edge = smoothstep(z[n], 0.03, 0.1);
    // Yele: sırt boyunca kabarık, çapraz oluklu bant
    const mane = (1 - smoothstep(back[n], 0.12, 0.15)) * smoothstep(y, 0.12, 0.26);
    const theta = Math.atan2(y - 0.42, x - 0.3);
    z[n] += edge * mane * (0.022 + 0.016 * Math.sin(theta * 38 + back[n] * 26));
    z[n] += edge * 0.035 * bump(x, y, 0.08, 0.62, 0.17); // yanak
    z[n] -= 0.03 * bump(x, y, 0.15, 0.815, 0.07); // göz çukuru
    z[n] += 0.04 * bump(x, y, 0.15, 0.812, 0.036); // göz
    z[n] += 0.022 * bump(x, y, 0.14, 0.87, 0.06); // kaş
    z[n] -= 0.045 * bump(x, y, 0.415, 0.5, 0.032); // burun deliği
    const mouth = segDist(x, y, 0.45, 0.425, 0.29, 0.47)[0];
    z[n] -= 0.03 * (1 - smoothstep(mouth, 0, 0.018)) * edge;
    z[n] -= 0.05 * bump(x, y, -0.07, 1.04, 0.045); // kulak içi
    z[n] = Math.max(0.004, z[n]);
  }
  const near = (n: number) => {
    if (inside[n]) return true;
    const i = n % (nx + 1);
    const j = Math.floor(n / (nx + 1));
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        const q = (j + b) * (nx + 1) + i + a;
        if (i + a >= 0 && i + a <= nx && j + b >= 0 && j + b <= ny && inside[q]) return true;
      }
    return false;
  };
  const ok = Uint8Array.from({ length: count }, (_, n) => (near(n) ? 1 : 0));
  const pos: number[] = [];
  const tri = (a: number, b: number, c: number) => {
    if (!inside[a] && !inside[b] && !inside[c]) return;
    pos.push(px[a], py[a], z[a], px[b], py[b], z[b], px[c], py[c], z[c]);
    pos.push(px[a], py[a], -z[a], px[c], py[c], -z[c], px[b], py[b], -z[b]);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const [b, c, d] = [a + 1, a + nx + 1, a + nx + 2];
      if (ok[a] && ok[b] && ok[d]) tri(a, b, d);
      if (ok[a] && ok[d] && ok[c]) tri(a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const welded = mergeVertices(g, 1e-4);
  welded.computeVertexNormals();
  welded.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(welded.attributes.position.count * 2), 2));
  return welded;
}

/** Yüzü +x'e bakan at. */
export function buildKnight(step: number): THREE.BufferGeometry {
  const seg = step < 0.015 ? 96 : 40;
  return merge([lathe([...FOOT, [0.3, 0.27], [0.31, 0.3], [0.26, 0.32], [0, 0.32]], seg), knightHead(step).translate(0, 0.28, 0)]);
}

/** Taşların yüzü -z'ye bakar (beyazın yönü); siyahlar 180° çevrilir. */
export function buildPiece(kind: PieceKind): THREE.BufferGeometry {
  if (kind === 'n') return buildKnight(0.024).rotateY(Math.PI / 2);
  const parts: THREE.BufferGeometry[] = [lathe(PROFILES[kind])];
  if (kind === 'r') parts.push(...ring(6, 0.245, () => new THREE.BoxGeometry(0.09, 0.12, 0.15), 1.05));
  if (kind === 'q') parts.push(...ring(8, 0.225, () => new THREE.SphereGeometry(0.045, 10, 8), 1.47));
  if (kind === 'k') {
    parts.push(new THREE.BoxGeometry(0.07, 0.26, 0.06).translate(0, 1.73, 0));
    parts.push(new THREE.BoxGeometry(0.2, 0.07, 0.06).translate(0, 1.76, 0));
  }
  return merge(parts);
}

/** Dev attan kopup 32 taşın yüzeyine konan noktalar. */
export function buildSwarm(knight: THREE.BufferGeometry, pieces: Record<PieceKind, THREE.BufferGeometry>, count: number) {
  const rand = seeded(7);
  const from = new Float32Array(count * 3);
  const to = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const v = new THREE.Vector3();
  const sampler = (g: THREE.BufferGeometry) => {
    // Tip tanımında eksik olan gerçek yöntem: sabit tohum verir.
    const s = new MeshSurfaceSampler(new THREE.Mesh(g));
    (s as unknown as { setRandomGenerator(fn: () => number): void }).setRandomGenerator(rand);
    return s.build();
  };
  const src = sampler(knight);
  const dst = Object.fromEntries(Object.entries(pieces).map(([k, g]) => [k, sampler(g)])) as Record<PieceKind, MeshSurfaceSampler>;
  for (let i = 0; i < count; i++) {
    src.sample(v);
    v.toArray(from, i * 3);
    const p = ALL_PIECES[i % ALL_PIECES.length];
    dst[p.kind].sample(v);
    const [x, z] = at(p.square);
    const turn = p.white ? 1 : -1;
    to.set([x + v.x * turn, v.y, z + v.z * turn], i * 3);
    seed[i] = rand();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(from, 3));
  g.setAttribute('aTo', new THREE.BufferAttribute(to, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 30);
  return g;
}

/* ── Devre kartı yolları ─────────────────────────────────── */
export const FLOOR_Y = -0.43;

/** Tahtanın kenarından dışarı uzanan, 45° kıvrılan bakır yollar ve uçlarındaki halkalar. */
export function buildTraces() {
  const rand = seeded(41);
  const pos: number[] = [];
  const dist: number[] = [];
  const seed: number[] = [];
  const idx: number[] = [];
  const vias: THREE.BufferGeometry[] = [];
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 17; i++) {
      const lane = (i - 8) * 0.47;
      // Yerel eksen: u dışarı, v yana. Yelpaze gibi açılır, yollar kesişmez.
      const fan = Math.sign(lane) * (1.2 + Math.abs(lane) * 0.85) * (i === 8 ? 0 : 1);
      const a = 4.4 + 0.5 + (8 - Math.abs(i - 8)) * 0.34;
      const b = a + Math.abs(fan);
      const end = b + 1.5 + rand() * 9;
      const pts: P[] = [[4.3, lane], [a, lane], [b, lane + fan], [end, lane + fan]];
      const w = i % 4 === 0 ? 0.075 : 0.038;
      const s = rand();
      let run = 0;
      const first = pos.length / 3;
      pts.forEach(([u, v], k) => {
        if (k) run += Math.hypot(u - pts[k - 1][0], v - pts[k - 1][1]);
        const dir = (m: number) => {
          const p = pts[Math.max(0, Math.min(pts.length - 2, m))];
          const q = pts[Math.max(0, Math.min(pts.length - 2, m)) + 1];
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
          return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
        };
        const d1 = dir(k - 1);
        const d2 = dir(k);
        let n: P = [-(d1[1] + d2[1]), d1[0] + d2[0]];
        const l = Math.hypot(...n) || 1;
        n = [n[0] / l, n[1] / l];
        const miter = w / Math.max(0.5, n[0] * -d1[1] + n[1] * d1[0]);
        for (const e of [-1, 1]) {
          const uu = u + n[0] * miter * e;
          const vv = v + n[1] * miter * e;
          const c = [[uu, vv], [-vv, uu], [-uu, -vv], [vv, -uu]][side];
          pos.push(c[0], 0, c[1]);
          dist.push(run);
          seed.push(s);
        }
        if (k) {
          const o = first + k * 2;
          idx.push(o - 2, o - 1, o, o, o - 1, o + 1);
        }
      });
      const [u, v] = pts[3];
      const c = [[u, v], [-v, u], [-u, -v], [v, -u]][side];
      vias.push(new THREE.RingGeometry(w * 1.2, w * 1.2 + 0.07, 20).rotateX(-Math.PI / 2).translate(c[0], 0, c[1]));
    }
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lines.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
  lines.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  lines.setIndex(idx);
  return { lines, vias: merge(vias) };
}

/* ── Hamle ağacı ─────────────────────────────────────────── */
export type TreeLabel = { san: string; pos: [number, number, number]; kind: 'best' | 'bad' };

/** Her dal, hamlenin gittiği kareden yükselir; iyi hamle daha yükseğe çıkar. Uçlar rakibin yanıtlarıdır. */
export function buildTree() {
  const rand = seeded(19);
  const thin: number[] = [];
  const thinT: number[] = [];
  const thinC: number[] = [];
  const tips: number[] = [];
  const tipC: number[] = [];
  const tipT: number[] = [];
  const stems: { geo: THREE.BufferGeometry; kind: 'best' | 'bad' | 'other' }[] = [];
  const labels: TreeLabel[] = [];
  const color = { best: [0.98, 0.68, 0.36], bad: [1, 0.33, 0.3], other: [0.86, 0.9, 0.8] };
  for (const b of BRANCHES) {
    const kind = b.san === 'Kd8' ? 'best' : b.san === 'b5' ? 'bad' : 'other';
    const [x, z] = at(b.to);
    const good = 1 - Math.min(1, (b.score - 1.9) / 7);
    const head = new THREE.Vector3(x * 1.12 + (rand() - 0.5) * 0.9, 2.5 + good * 2.5, z * 1.12 + 0.5 + (rand() - 0.5) * 0.9);
    const foot = new THREE.Vector3(x, 0.05, z);
    const curve = new THREE.CatmullRomCurve3([foot, new THREE.Vector3(x, 1.2, z), head]);
    stems.push({ geo: new THREE.TubeGeometry(curve, 24, kind === 'other' ? 0.018 : 0.05, 6), kind });
    if (kind !== 'other') labels.push({ san: b.san, pos: [head.x, head.y, head.z], kind });
    for (let i = 0; i < b.replies; i++) {
      const k = (i + 0.5) / b.replies;
      const a = i * 2.39996;
      const r = Math.sqrt(k) * (kind === 'other' ? 1.05 : 1.45);
      const up = (1 - k * 0.72) * (kind === 'other' ? 1.15 : 1.5) * (0.8 + rand() * 0.35);
      const tip = [head.x + Math.cos(a) * r, head.y + up, head.z + Math.sin(a) * r];
      thin.push(head.x, head.y, head.z, ...tip);
      thinT.push(0.5, 1);
      thinC.push(...color[kind], ...color[kind]);
      tips.push(...tip);
      tipC.push(...color[kind]);
      tipT.push(0.9 + rand() * 0.1);
    }
  }
  const geo = (p: number[], c: number[], t: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(c, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
    return g;
  };
  return { lines: geo(thin, thinC, thinT), tips: geo(tips, tipC, tipT), stems, labels };
}
