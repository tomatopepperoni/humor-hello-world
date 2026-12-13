import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { STOPS_TO_COLUMBIA } from "@/lib/line1";
import { inside, rng, type Geo, type Pt } from "./geo";

/**
 * The city around the 1 line: buildings, Central Park, landmarks, the ferry
 * and clouds. Everything is built from primitives in code (no downloaded
 * models), and repeated things are instanced so the whole city is a handful
 * of draw calls.
 */

export type Diorama = {
  group: THREE.Group;
  /** call every frame; night is 0–1 */
  update: (time: number, night: number, motion: boolean) => void;
  /** where the Columbia Christmas tree stands (winter only), for its label */
  treeAt: THREE.Vector3 | null;
  /** run the tree lighting again: the bulbs come on bottom to top with a white flash */
  lightTree: () => void;
  /** places worth a label you can tap (Santa, the Rockefeller tree, Liberty); the label rides on obj */
  spots: Spot[];
};

export type Spot = { name: string; title: string; obj: THREE.Object3D; y: number };

/** Winter look: snow on the roofs and lawns, and a lit Christmas tree at Columbia. */
export type DioramaOptions = { winter: boolean };

const SNOW = 0xf4f7fb;
const BULBS = [0xff3b3b, 0xffd23f, 0x3fa9ff, 0x46e07a, 0xfff1c9];

type V = (p: Pt, y?: number) => THREE.Vector3;

const PASTELS = [0xffc9a8, 0xffe28a, 0xc4e2ff, 0xd9ccff, 0xbfeccc, 0xffc2cf, 0xf3dcc0, 0xb8e8e0];
const SLAB = 10;

function boxGeo0() {
  const b = new THREE.BoxGeometry(1, 1, 1);
  b.translate(0, 0.5, 0);
  return b;
}

function distToLine(p: Pt, pts: Pt[]) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

/** How tall the city is at a given point: tall downtown and midtown, low in the Village and uptown. */
function zoneHeight(y: number, g: Geo, r: () => number) {
  const st = g.stations;
  const fidi = st[3].y; // Chambers St
  const village = st[8].y; // 14 St
  const midS = st[11].y; // 28 St
  const midN = st[15].y; // 59 St
  const lerp = (a: number, b: number) => a + (b - a) * r();
  if (y > fidi) return lerp(26, 78);
  if (y > village) return lerp(10, 24);
  if (y > midS) return lerp(16, 40);
  if (y > midN) return lerp(34, 96);
  return lerp(14, 34);
}

export function buildDiorama(g: Geo, v: V, lineNear: (p: Pt) => number, opts: DioramaOptions = { winter: false }): Diorama {
  const { winter } = opts;
  let treeAt: THREE.Vector3 | null = null;
  let lightTree = () => {};
  const group = new THREE.Group();
  const r = rng(21);
  const updaters: ((time: number, night: number, motion: boolean) => void)[] = [];

  /* ---------------- buildings ---------------- */
  type B = { x: number; y: number; w: number; d: number; h: number; c: number; lit: boolean };
  const blocks: B[] = [];
  const bw = 66;
  const bd = 20;
  const xs = g.manhattan.map((p) => p.x);
  const ys = g.manhattan.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // landmark plots: no generic blocks here
  const ROCK = g.at(40.7587, -73.9787);
  const CHRYSLER = g.at(40.7516, -73.9755);
  const FLATIRON = g.at(40.7411, -73.9897);
  const BRIDGE: [Pt, Pt] = [g.at(40.7077, -73.9986), g.at(40.7044, -73.9951)];
  // the East Side: the Met (in the park, on Fifth), the Guggenheim, the UN on the river
  const MET = g.at(40.7794, -73.9632);
  const GUGG = g.at(40.783, -73.959);
  const UN = g.at(40.7497, -73.9702);
  const clear: { p: Pt; r: number }[] = [
    { p: GUGG, r: 40 },
    { p: UN, r: 70 },
    { p: { x: ROCK.x, y: ROCK.y + 62 }, r: 100 },
    { p: CHRYSLER, r: 42 },
    { p: FLATIRON, r: 38 },
    { p: BRIDGE[0], r: 70 },
  ];
  for (let y = minY; y < maxY; y += bd + 9) {
    for (let x = minX; x < maxX; x += bw + 13) {
      // a block is two or three buildings side by side
      const parts = r() < 0.5 ? 2 : 3;
      const pw = bw / parts;
      for (let k = 0; k < parts; k++) {
        const cx = x + pw * k + pw / 2;
        const cy = y + bd / 2;
        const c1 = { x: cx - pw / 2 + 3, y: cy - bd / 2 + 3 };
        const c2 = { x: cx + pw / 2 - 3, y: cy + bd / 2 - 3 };
        if (!inside(c1, g.manhattan) || !inside(c2, g.manhattan)) continue;
        if (inside({ x: cx, y: cy }, g.park)) continue;
        if (clear.some((c) => Math.hypot(cx - c.p.x, cy - c.p.y) < c.r)) continue;
        const near = lineNear({ x: cx, y: cy });
        if (near < 34) continue; // keep the viaduct clear
        if (r() < 0.1) continue; // the odd courtyard or plaza
        // low along the line so the trains stay in view
        let h = Math.min(zoneHeight(cy, g, r) * (0.7 + r() * 0.5), near < 110 ? 12 + near * 0.12 : Infinity);
        // low blocks around Rockefeller Center so its tree shows from every side
        if (Math.hypot(cx - ROCK.x, cy - ROCK.y - 62) < 190) h = Math.min(h, 24);
        blocks.push({ x: cx, y: cy, w: pw - 3, d: bd, h, c: PASTELS[Math.floor(r() * PASTELS.length)], lit: r() < 0.55 });
      }
    }
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const bMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const buildings = new THREE.InstancedMesh(boxGeo, bMat, blocks.length);
  const roofGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.18);
  roofGeo.translate(0, 0.5, 0);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), blocks.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  blocks.forEach((b, i) => {
    const p = v({ x: b.x, y: b.y }, SLAB);
    m.compose(p, q, new THREE.Vector3(b.w, b.h, b.d));
    buildings.setMatrixAt(i, m);
    buildings.setColorAt(i, col.setHex(b.c));
    m.compose(new THREE.Vector3(p.x, SLAB + b.h, p.z), q, new THREE.Vector3(b.w * 0.86, 3, b.d * 0.8));
    roofs.setMatrixAt(i, m);
    // in winter every roof has a snow cap
    roofs.setColorAt(i, winter ? col.setHex(SNOW).offsetHSL(0, 0, -((i * 7) % 5) * 0.012) : col.setHex(b.c).offsetHSL(0, 0.05, 0.04));
  });
  buildings.castShadow = buildings.receiveShadow = true;
  roofs.castShadow = roofs.receiveShadow = true;
  group.add(buildings, roofs);

  // window bands: blue glass by day, warm light at night
  const bands: { p: THREE.Vector3; s: THREE.Vector3 }[] = [];
  for (const b of blocks) {
    if (!b.lit) continue;
    const floors = Math.min(6, Math.floor(b.h / 11));
    for (let f = 1; f <= floors; f++) {
      const y = SLAB + (b.h * f) / (floors + 1);
      bands.push({ p: v({ x: b.x, y: b.y }, y), s: new THREE.Vector3(b.w + 0.6, 1.7, b.d + 0.6) });
    }
  }
  const winMat = new THREE.MeshStandardMaterial({ color: 0xbfe2f5, roughness: 0.25, metalness: 0.1, emissive: 0xffc970, emissiveIntensity: 0 });
  const wins = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), winMat, bands.length);
  bands.forEach((b, i) => {
    m.compose(b.p, q, b.s);
    wins.setMatrixAt(i, m);
  });
  group.add(wins);
  updaters.push((_, night) => {
    winMat.emissiveIntensity = night * 1.15;
    winMat.color.setHex(night > 0.5 ? 0x4b4a5e : 0xbfe2f5);
  });

  /* ---------------- New Jersey and Brooklyn: a low, muted skyline along the water ---------------- */
  {
    const far: { x: number; y: number; w: number; h: number }[] = [];
    const fr = rng(31);
    for (const poly of [g.nj, g.bk]) {
      for (let i = 0; i < 2600 && far.length < 900; i++) {
        const p = { x: fr() * g.width, y: fr() * g.height };
        if (!inside(p, poly)) continue;
        const shore = Math.min(...g.manhattan.map((e) => Math.hypot(e.x - p.x, e.y - p.y)));
        if (shore > 620 || shore < 170) continue;
        far.push({ x: p.x, y: p.y, w: 20 + fr() * 26, h: 6 + fr() * (shore < 330 ? 26 : 12) });
      }
    }
    const fm = new THREE.InstancedMesh(boxGeo0(), new THREE.MeshStandardMaterial({ roughness: 0.95 }), far.length);
    const greys = [0xe8e2d6, 0xdfe4e6, 0xe9dccf, 0xdad9e6];
    far.forEach((f, i) => {
      m.compose(v(f, 2), q, new THREE.Vector3(f.w, f.h, f.w * 0.7));
      fm.setMatrixAt(i, m);
      fm.setColorAt(i, col.setHex(greys[i % greys.length]));
    });
    fm.receiveShadow = true;
    group.add(fm);
  }

  /* ---------------- Central Park ---------------- */
  const uTime = { value: 0 };
  const res = g.at(40.7856, -73.9622);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({ color: 0x8fd3f0, roughness: 0.2 }));
  pool.rotation.x = -Math.PI / 2;
  pool.scale.set(70, 44, 1);
  pool.position.copy(v(res, SLAB + 2.3));
  group.add(pool);

  const trees: Pt[] = [];
  const pxs = g.park.map((p) => p.x);
  const pys = g.park.map((p) => p.y);
  const tr = rng(4);
  for (let i = 0; i < 900 && trees.length < 420; i++) {
    const p = { x: Math.min(...pxs) + tr() * (Math.max(...pxs) - Math.min(...pxs)), y: Math.min(...pys) + tr() * (Math.max(...pys) - Math.min(...pys)) };
    if (!inside(p, g.park) || Math.hypot((p.x - res.x) / 78, (p.y - res.y) / 52) < 1) continue;
    if (Math.hypot((p.x - MET.x) / 70, (p.y - MET.y) / 165) < 1) continue; // the Met's plot
    trees.push(p);
  }
  // a few street trees along the Hudson and in Battery Park
  for (let i = 0; i < 600 && trees.length < 520; i++) {
    const p = { x: minX + tr() * (maxX - minX), y: minY + tr() * (maxY - minY) };
    if (!inside(p, g.manhattan)) continue;
    const edge = g.manhattan.some((e) => Math.hypot(e.x - p.x, e.y - p.y) < 60);
    if (edge && lineNear(p) > 30) trees.push(p);
  }
  const trunkGeo = new THREE.CylinderGeometry(1.2, 1.6, 9, 6);
  trunkGeo.translate(0, 4.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(7, 1);
  crownGeo.translate(0, 13, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true });
  crownMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
         float sway = sin(uTime * 1.7 + ip.x * 0.05 + ip.z * 0.03) * 0.09 * max(position.y - 6.0, 0.0);
         transformed.x += sway;
         transformed.z += sway * 0.6;`
      );
  };
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x9a6b45, roughness: 0.9 }), trees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, trees.length);
  const greens = [0x6cc77a, 0x5bbd6e, 0x7fd08a, 0x8ed99a, 0x55b56a];
  trees.forEach((p, i) => {
    const s = 0.7 + tr() * 0.7;
    m.compose(v(p, SLAB + 2), q, new THREE.Vector3(s, s * (0.9 + tr() * 0.3), s));
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, col.setHex(greens[i % greens.length]));
    if (winter) crowns.setColorAt(i, col.lerp(new THREE.Color(SNOW), 0.5)); // frosted
  });
  trunks.castShadow = crowns.castShadow = true;
  crowns.receiveShadow = true;
  group.add(trunks, crowns);
  updaters.push((time, _, motion) => {
    if (motion) uTime.value = time;
  });

  /* ---------------- landmarks ---------------- */
  const std = (c: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
  const add = (mesh: THREE.Mesh, at: THREE.Vector3) => {
    mesh.position.add(at);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, y = 0) => {
    const mm = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(2, w / 8)), mat);
    mm.position.y = y + h / 2;
    return mm;
  };
  const UP = new THREE.Vector3(0, 1, 0);
  /** a cylinder from a to b (radius r0 at a, r1 at b) */
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, mat: THREE.Material) => {
    const d = b.clone().sub(a);
    const mm = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, d.length(), 10), mat);
    mm.position.copy(a).addScaledVector(d, 0.5);
    mm.quaternion.setFromUnitVectors(UP, d.normalize());
    mm.castShadow = true;
    return mm;
  };
  const spots: Spot[] = [];
  const red = std(0xd62828, { roughness: 0.55, emissive: 0xd62828, emissiveIntensity: 0 });
  updaters.push((_, night) => (red.emissiveIntensity = night * 0.45));
  const fur = std(0xffffff, { roughness: 0.95 });
  /** a Santa hat: red cone, white brim and pompom (size = brim radius) */
  const santaHat = (size: number) => {
    const hat = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(size, size * 2.2, 16), red);
    cone.position.set(size * 0.25, size * 1.1, 0);
    cone.rotation.z = -0.45;
    const brim = new THREE.Mesh(new THREE.TorusGeometry(size, size * 0.3, 8, 20), fur);
    brim.rotation.x = Math.PI / 2;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(size * 0.36, 10, 8), fur);
    pom.position.set(size * 0.95, size * 2.05, 0);
    hat.add(cone, brim, pom);
    hat.traverse((o) => (o.castShadow = true));
    return hat;
  };

  /* Christmas trees (winter): every tree shares one string of bulbs */
  type Bulb = { p: THREE.Vector3; h: number; c: number };
  const bulbs: Bulb[] = [];
  const stars: THREE.Mesh[] = [];
  const needles = std(0x1f6b3a, { roughness: 0.8, flatShading: true });
  const bark = std(0x7a5233, { roughness: 0.9 });
  const plant = (base: THREE.Vector3, s: number, count: number) => {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * s, 3.2 * s, 10 * s, 8), bark);
    trunk.position.y = 5 * s;
    add(trunk, base.clone());
    // three tiers: [radius, height, centre y]
    const tiers: [number, number, number][] = [[19, 26, 20], [14.5, 22, 34], [9.5, 18, 46]];
    for (const [rad, h, y] of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad * s, h * s, 10), needles);
      cone.position.y = y * s;
      add(cone, base.clone());
    }
    // one string of lights spiralling up the tree
    for (let i = 0; i < count; i++) {
      const k = i / (count - 1);
      const y = 9 + k * 45; // from the lowest branches to under the star
      const tier = tiers.find(([, h, cy]) => y <= cy + h / 2 - 1) ?? tiers[2];
      const [rad, h, cy] = tier;
      const radius = rad * ((cy + h / 2 - y) / h) + 0.6;
      const a = k * Math.PI * 2 * 6.5;
      bulbs.push({
        p: base.clone().add(new THREE.Vector3(Math.cos(a) * radius * s, y * s, Math.sin(a) * radius * s)),
        h: k,
        c: BULBS[i % BULBS.length],
      });
    }
    // the star
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const rr = (i % 2 ? 2.6 : 6) * s;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      if (i === 0) star.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else star.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    const starGeo = new THREE.ExtrudeGeometry(star, { depth: 1.6 * s, bevelEnabled: false });
    starGeo.center();
    const starMesh = new THREE.Mesh(starGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd23f), toneMapped: false }));
    starMesh.position.copy(base).setY(base.y + 60 * s);
    group.add(starMesh);
    stars.push(starMesh);
    return starMesh;
  };

  // Empire State Building
  {
    const at = v(g.at(40.7484, -73.9857), SLAB);
    const stone = std(0xf3e2c2);
    add(box(56, 70, 44, stone), at);
    add(box(40, 70, 32, stone, 70), at);
    add(box(26, 46, 22, stone, 140), at);
    add(box(14, 22, 12, stone, 186), at);
    const top = add(new THREE.Mesh(new THREE.CylinderGeometry(3, 5, 24, 8), std(0xe8d4ae)), at.clone().setY(at.y + 220));
    const antenna = add(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 30, 6), std(0x9aa0a8)), at.clone().setY(at.y + 247));
    const glow = std(0xff9ec8, { emissive: 0xff7bb0, emissiveIntensity: 0 });
    top.material = glow;
    void antenna;
    const ew = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), std(0xbfe2f5, { emissive: 0xffd47a, emissiveIntensity: 0, roughness: 0.3 }));
    for (const [y, w, d] of [
      [20, 57, 45],
      [45, 57, 45],
      [95, 41, 33],
      [120, 41, 33],
      [160, 27, 23],
    ]) {
      const b = ew.clone();
      b.scale.set(w, 3, d);
      b.position.copy(at).setY(at.y + y);
      group.add(b);
    }
    updaters.push((_, night) => {
      glow.emissiveIntensity = 0.3 + night * 2.2;
      (ew.material as THREE.MeshStandardMaterial).emissiveIntensity = night * 1.5;
    });
  }

  // One World Trade Center: a tapered glass prism with a spire
  {
    const at = v(g.at(40.7127, -74.0134), SLAB);
    at.x += 40;
    const glass = std(0xbfdcf2, { metalness: 0.35, roughness: 0.15, emissive: 0x9fc9ff, emissiveIntensity: 0 });
    const t = new THREE.Mesh(new THREE.CylinderGeometry(14, 30, 250, 4, 1), glass);
    t.rotation.y = Math.PI / 4;
    t.position.y = 125;
    add(t, at);
    add(new THREE.Mesh(new THREE.CylinderGeometry(1, 2, 70, 6), std(0xdfe3e8)), at.clone().setY(at.y + 285));
    const tip = add(new THREE.Mesh(new THREE.SphereGeometry(2.6, 10, 8), std(0xffffff, { emissive: 0xff4d4d, emissiveIntensity: 0 })), at.clone().setY(at.y + 322));
    updaters.push((time, night) => {
      glass.emissiveIntensity = night * 0.25;
      (tip.material as THREE.MeshStandardMaterial).emissiveIntensity = night > 0.2 ? (Math.sin(time * 3) > 0 ? 2.5 : 0.2) : 0;
    });
  }

  // Statue of Liberty: star fort, granite pedestal, robed copper figure with torch and tablet
  {
    const at = v(g.at(40.6948, -74.0335), -2);
    const isle = add(new THREE.Mesh(new THREE.CylinderGeometry(62, 70, 8, 32), std(winter ? 0xe9eef2 : 0xa7dc93, { roughness: 0.9 })), at.clone());
    isle.position.y += 4;
    // Fort Wood: an eleven-point star
    const fort = new THREE.Shape();
    for (let i = 0; i < 22; i++) {
      const rr = i % 2 ? 24 : 36;
      const a = (i / 22) * Math.PI * 2;
      if (i === 0) fort.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else fort.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    const fortGeo = new THREE.ExtrudeGeometry(fort, { depth: 8, bevelEnabled: false });
    fortGeo.rotateX(-Math.PI / 2);
    add(new THREE.Mesh(fortGeo, std(0xe6d8bd)), at.clone().setY(at.y + 8));
    const granite = std(0xdccdb0);
    add(box(26, 4, 26, granite), at.clone().setY(at.y + 16));
    add(box(20, 24, 20, granite), at.clone().setY(at.y + 20));
    add(box(23, 3, 23, granite), at.clone().setY(at.y + 44));
    add(box(15, 5, 15, granite), at.clone().setY(at.y + 47));

    // the figure, built at its own scale on top of the pedestal
    const lady = new THREE.Group();
    const copper = std(0x9adcc4, { roughness: 0.55, metalness: 0.05 });
    const robe = new THREE.LatheGeometry(
      [[5.6, 0], [6, 3], [5.2, 10], [4.4, 18], [4.6, 23], [4.1, 27], [2.6, 29.5], [1.3, 30.5]].map(([x, y]) => new THREE.Vector2(x, y)),
      18
    );
    lady.add(new THREE.Mesh(robe, copper));
    const sh = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), copper);
    sh.scale.set(4.4, 2, 3.2);
    sh.position.y = 28.5;
    lady.add(sh);
    lady.add(limb(new THREE.Vector3(0, 30, 0), new THREE.Vector3(0, 32, 0), 1.2, 1.1, copper));
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.3, 16, 12), copper);
    head.position.y = 33.6;
    lady.add(head);
    // crown: a band and seven rays fanning out
    const band = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.45, 6, 18), copper);
    band.position.y = 35;
    band.rotation.x = Math.PI / 2;
    lady.add(band);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.12 + (i / 6) * 0.76);
      const dir = new THREE.Vector3(Math.cos(a) * 0.75, Math.sin(a) * 0.6 + 0.2, -0.35).normalize();
      const ray = new THREE.Mesh(new THREE.ConeGeometry(0.45, 4.6, 5), copper);
      ray.quaternion.setFromUnitVectors(UP, dir);
      ray.position.set(0, 35, 0).addScaledVector(dir, 3.8);
      lady.add(ray);
    }
    // right arm up with the torch, left arm holding the tablet
    lady.add(limb(new THREE.Vector3(2.8, 28.5, 0), new THREE.Vector3(4.6, 37, 0.4), 1.25, 1, copper));
    lady.add(limb(new THREE.Vector3(4.6, 37, 0.4), new THREE.Vector3(5.4, 44, 0.6), 1, 0.85, copper));
    lady.add(limb(new THREE.Vector3(5.4, 44, 0.6), new THREE.Vector3(5.6, 46.5, 0.6), 0.7, 0.7, copper));
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.1, 1.6, 12), copper);
    cup.position.set(5.6, 47.3, 0.6);
    lady.add(cup);
    const flameMat = new THREE.MeshStandardMaterial({ color: 0xffd25a, emissive: 0xffb300, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.3 });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3.6, 10), flameMat);
    flame.position.set(5.6, 49.8, 0.6);
    lady.add(flame);
    lady.add(limb(new THREE.Vector3(-2.8, 28.2, 0), new THREE.Vector3(-3.8, 22.5, 1.4), 1.2, 1, copper));
    const tablet = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7, 4.2), copper);
    tablet.position.set(-4.3, 22, 2.2);
    tablet.rotation.set(0.1, 0, 0.12);
    lady.add(tablet);
    if (winter) {
      const hat = santaHat(2.5);
      hat.position.set(0, 36.3, 0);
      hat.rotation.y = Math.PI / 2;
      lady.add(hat);
    }
    lady.traverse((o) => (o.castShadow = true));
    lady.scale.setScalar(1.55);
    lady.position.copy(at).setY(at.y + 52);
    group.add(lady);
    spots.push({ name: winter ? "🗽 Liberty (in a Santa hat)" : "🗽 Statue of Liberty", title: "The Statue of Liberty", obj: lady, y: 56 });
    updaters.push((time, night, motion) => {
      flameMat.emissiveIntensity = 0.6 + night * 2.4 + (motion ? Math.sin(time * 6) * 0.25 : 0);
    });
  }

  // Rockefeller Center: 30 Rock, the rink, and (in December) the big tree
  {
    const at = v(ROCK, SLAB);
    const lime = std(0xe7dcc6);
    add(box(76, 22, 58, lime), at.clone());
    add(box(44, 158, 26, lime, 22), at.clone());
    add(box(34, 30, 22, lime, 180), at.clone());
    add(box(22, 14, 16, lime, 210), at.clone());
    // vertical window strips that light up at night
    const strip = std(0x9cb4c8, { emissive: 0xffd47a, emissiveIntensity: 0, roughness: 0.35 });
    for (let k = -3; k <= 3; k++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(2.2, 150, 27), strip);
      st.position.copy(at).add(new THREE.Vector3(k * 5.6, 24 + 75, 0));
      group.add(st);
    }
    const plaza = at.clone().add(new THREE.Vector3(0, 0, 122));
    add(new THREE.Mesh(new RoundedBoxGeometry(58, 2.4, 30, 2, 1), std(0xe9f6ff, { roughness: 0.12, metalness: 0.1 })), plaza.clone().setY(plaza.y + 1.2));
    const gold = std(0xf2c14e, { metalness: 0.7, roughness: 0.25, emissive: 0xb8860b, emissiveIntensity: 0.15 });
    add(new THREE.Mesh(new THREE.SphereGeometry(3.4, 14, 10), gold), plaza.clone().add(new THREE.Vector3(0, 7, -17)));
    // flags around the rink
    for (let k = 0; k < 8; k++) {
      const fx = -26 + k * 7.4;
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 16, 5), std(0xdfe3e8)), plaza.clone().add(new THREE.Vector3(fx, 8, 17)));
      const fl = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 0.3), std(PASTELS[k % PASTELS.length]));
      fl.position.copy(plaza).add(new THREE.Vector3(fx + 2.6, 14.5, 17));
      group.add(fl);
    }
    if (winter) {
      const base = at.clone().add(new THREE.Vector3(0, 0, 66));
      plant(base, 1.6, 170);
      const anchor = new THREE.Object3D();
      anchor.position.copy(base).setY(base.y + 108);
      group.add(anchor);
      spots.push({ name: "🎄 Rockefeller tree", title: "The Rockefeller Center Christmas tree", obj: anchor, y: 0 });
    }
    updaters.push((_, night) => {
      strip.emissiveIntensity = night * 1.3;
    });
  }

  // Chrysler Building: brick tower with a stepped steel crown and spire
  {
    const at = v(CHRYSLER, SLAB);
    const brick = std(0xe8e3da);
    add(box(40, 60, 40, brick), at.clone());
    add(box(30, 90, 30, brick, 60), at.clone());
    const steel = std(0xe6edf3, { metalness: 0.85, roughness: 0.22, emissive: 0xfff0c8, emissiveIntensity: 0 });
    for (let k = 0; k < 6; k++) {
      const rad = 15 - k * 2.3;
      const tier = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), steel);
      tier.scale.y = 1.25;
      add(tier, at.clone().setY(at.y + 150 + k * 6.5));
    }
    add(new THREE.Mesh(new THREE.ConeGeometry(1.6, 34, 8), steel), at.clone().setY(at.y + 206));
    updaters.push((_, night) => {
      steel.emissiveIntensity = night * 0.9;
    });
  }

  // Flatiron: a wedge on its triangle of a block
  {
    const at = v(FLATIRON, SLAB);
    const stone = std(0xecd2ab);
    const wedge = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 72, 3), stone);
    wedge.position.y = 36;
    wedge.rotation.y = Math.PI / 2;
    add(wedge, at.clone());
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(29.5, 29.5, 4, 3), std(0xd6b98f));
    cap.position.y = 73;
    cap.rotation.y = Math.PI / 2;
    add(cap, at.clone());
  }

  // Brooklyn Bridge: two granite towers with twin Gothic arches, four main cables, the
  // diagonal stays that make its web, anchorages at each end, and lights at night
  {
    const a = v(BRIDGE[0], 0);
    const b = v(BRIDGE[1], 0);
    const span = a.distanceTo(b);
    const ext = span * 0.6;
    const bridge = new THREE.Group();
    bridge.position.lerpVectors(a, b, 0.5);
    bridge.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
    const stoneMat = std(0xcdb898, { roughness: 0.85, emissive: 0xffc98a, emissiveIntensity: 0 });
    const H = 100;
    const TW = 40; // tower width across the bridge
    const DECK = 30;
    // two roadways pass through the two arches
    for (const z of [-9, 9]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(span + ext * 2, 4, 13), std(0x7d8590));
      deck.position.set(0, DECK, z);
      bridge.add(deck);
    }
    // the promenade between them, raised, stopping at the towers
    for (const x0 of [-span / 2 - ext, -span / 2 + 8, span / 2 + 8]) {
      const len = x0 === -span / 2 + 8 ? span - 16 : ext - 8;
      const walk = new THREE.Mesh(new THREE.BoxGeometry(len, 1.6, 5), std(0xb08d62, { roughness: 0.9 }));
      walk.position.set(x0 + len / 2, DECK + 5, 0);
      bridge.add(walk);
    }
    // each tower: a solid base, three piers, and a top block with two pointed (Gothic) arches
    const top = H - 24;
    const spandrels = [-8.75, 8.75].map((cz) => {
      const hw = 5.3;
      const spandrel = new THREE.Shape();
      spandrel.moveTo(cz - hw, top - 13);
      spandrel.quadraticCurveTo(cz - hw, top - 3, cz, top + 0.5);
      spandrel.quadraticCurveTo(cz + hw, top - 3, cz + hw, top - 13);
      spandrel.lineTo(cz + hw, top + 1);
      spandrel.lineTo(cz - hw, top + 1);
      spandrel.closePath();
      return spandrel;
    });
    const archGeo = new THREE.ExtrudeGeometry(spandrels, { depth: 14, bevelEnabled: false });
    archGeo.translate(0, 0, -7);
    for (const x of [-span / 2, span / 2]) {
      const parts: [number, number, number, number][] = [
        // [z, width, y0, y1]
        [0, TW, 0, DECK - 4],
        [-17, 6.5, 0, H],
        [0, 7, 0, H],
        [17, 6.5, 0, H],
        [0, TW, top, H],
      ];
      for (const [z, wdt, y0, y1] of parts) {
        const pc = new THREE.Mesh(new RoundedBoxGeometry(14, y1 - y0, wdt, 2, 1), stoneMat);
        pc.position.set(x, (y0 + y1) / 2, z);
        bridge.add(pc);
      }
      const arch = new THREE.Mesh(archGeo, stoneMat);
      arch.rotation.y = Math.PI / 2;
      arch.position.set(x, 0, 0);
      bridge.add(arch);
      const capStone = new THREE.Mesh(new RoundedBoxGeometry(16, 4, TW - 2, 2, 1), std(0xbba67f, { roughness: 0.85 }));
      capStone.position.set(x, H + 1.5, 0);
      bridge.add(capStone);
      // a wreath on each face in December
      if (winter) {
        for (const sx of [-1, 1]) {
          const wr = new THREE.Mesh(new THREE.TorusGeometry(3.6, 1.2, 6, 16), std(0x1f6b3a, { roughness: 0.8 }));
          wr.position.set(x + sx * 8.2, H - 10, 0);
          wr.rotation.y = Math.PI / 2;
          bridge.add(wr);
        }
      }
    }
    // stone anchorages where the cables come down
    for (const x of [-span / 2 - ext, span / 2 + ext]) {
      const anc = new THREE.Mesh(new RoundedBoxGeometry(34, 44, TW + 6, 2, 2), stoneMat);
      anc.position.set(x, 22, 0);
      bridge.add(anc);
    }
    // main cables: up from the anchorages to the tower tops, sagging to the deck in the middle
    const cableY = (x: number) => {
      const ax = Math.abs(x);
      if (ax <= span / 2) return DECK + 7 + (H - 6 - DECK - 7) * (ax / (span / 2)) ** 2;
      const t = (ax - span / 2) / ext;
      return H - 6 - (H - 6 - 44) * (t * 0.55 + t * t * 0.45);
    };
    const cableMat = std(0xe8ecf0, { roughness: 0.4 });
    const lightPts: THREE.Vector3[] = [];
    const hang: number[] = [];
    for (const z of [-17, -2, 2, 17]) {
      const pts: THREE.Vector3[] = [];
      const outer = Math.abs(z) > 10;
      for (let i = 0; i <= 64; i++) {
        const x = -span / 2 - ext + ((span + ext * 2) * i) / 64;
        pts.push(new THREE.Vector3(x, cableY(x), z));
        if (outer && i % 2 === 0) lightPts.push(new THREE.Vector3(x, cableY(x) + 1.3, z));
        if (i % 2 === 1) hang.push(x, cableY(x), z, x, DECK + 2, z);
      }
      bridge.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, outer ? 1 : 0.7, 6), cableMat));
    }
    // diagonal stays fanning out from each tower top, the bridge's famous web
    for (const tx of [-span / 2, span / 2]) {
      for (const z of [-17, 17]) {
        for (let k = 1; k <= 9; k++) {
          for (const dir of [-1, 1]) {
            const x = tx + dir * k * ((span / 2) / 11);
            if (Math.abs(x) > span / 2 + ext - 6) continue;
            hang.push(tx, H - 8, z, x, DECK + 2, z);
          }
        }
      }
    }
    const hangGeo = new THREE.BufferGeometry();
    hangGeo.setAttribute("position", new THREE.Float32BufferAttribute(hang, 3));
    bridge.add(new THREE.LineSegments(hangGeo, new THREE.LineBasicMaterial({ color: 0xd5dbe1 })));
    const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(1.2, 6, 5), new THREE.MeshBasicMaterial({ color: 0xfff2c4, toneMapped: false }), lightPts.length);
    lightPts.forEach((p, i) => {
      m.compose(p, q, new THREE.Vector3(1, 1, 1));
      lights.setMatrixAt(i, m);
    });
    bridge.add(lights);
    bridge.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o !== lights) o.castShadow = o.receiveShadow = true;
    });
    group.add(bridge);
    const anchor = new THREE.Object3D();
    anchor.position.set(0, H + 20, 0);
    bridge.add(anchor);
    spots.push({ name: "🌉 Brooklyn Bridge", title: "The Brooklyn Bridge", obj: anchor, y: 0 });
    updaters.push((_, night) => {
      lights.visible = night > 0.15;
      (lights.material as THREE.MeshBasicMaterial).color.setHex(0xfff2c4).multiplyScalar(0.6 + night * 1.6);
      stoneMat.emissiveIntensity = night * 0.35; // floodlit towers
    });
  }

  // Times Square: a knot of short towers wrapped in blinking billboards
  {
    const at = v(g.at(40.758, -73.9855), SLAB);
    const boards: THREE.MeshStandardMaterial[] = [];
    const hues = [0xff5d8f, 0x4cc9f0, 0xffd60a, 0x7b61ff, 0x06d6a0, 0xff8a3d];
    for (let i = 0; i < 6; i++) {
      const off = new THREE.Vector3(((i % 3) - 1) * 34 + 40, 0, (Math.floor(i / 3) - 0.5) * 34);
      const h = 60 + (i % 3) * 22;
      add(box(26, h, 26, std(0xeee6f6)), at.clone().add(off));
      const mat = std(hues[i], { emissive: hues[i], emissiveIntensity: 0.6, roughness: 0.4 });
      boards.push(mat);
      const bb = new THREE.Mesh(new THREE.BoxGeometry(27, 18, 27), mat);
      bb.position.copy(at).add(off).setY(at.y + h - 16);
      group.add(bb);
    }
    updaters.push((time, night) => {
      boards.forEach((b, i) => (b.emissiveIntensity = (0.5 + night * 1.6) * (0.55 + 0.45 * Math.sin(time * (2 + i * 0.4) + i))));
    });
  }

  // Columbia: Low Library (columns + dome) on its lawn, and the finish arch over the track
  {
    const at = v(g.at(40.8079, -73.9622), SLAB);
    const lawn = add(new THREE.Mesh(new RoundedBoxGeometry(190, 3, 150, 2, 1.5), std(winter ? SNOW : 0xa8dd92, { roughness: 0.95 })), at.clone());
    lawn.position.y += 1.5;
    const stone = std(0xf4ead6);
    add(box(120, 8, 90, stone, 3), at.clone());
    add(box(96, 34, 70, stone, 11), at.clone());
    const colGeo = new THREE.CylinderGeometry(2.4, 2.6, 30, 10);
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Mesh(colGeo, std(0xffffff));
      c.position.set(-35 + i * 10, 26, 38);
      add(c, at.clone());
    }
    add(new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 8, 24), stone), at.clone().setY(at.y + 49));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(28, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), std(0x9fd3e8, { roughness: 0.4 }));
    dome.position.y = 53;
    add(dome, at.clone());
    add(new THREE.Mesh(new THREE.SphereGeometry(3, 10, 8), std(0xfccc0a, { emissive: 0xfccc0a, emissiveIntensity: 0.5 })), at.clone().setY(at.y + 84));

    // Christmas tree lighting on the lawn in front of the steps, with two small trees beside it
    if (winter) {
      // east side of the lawn, away from the station and its label on Broadway
      const front = at.clone().add(new THREE.Vector3(62, 3, 58));
      plant(front, 1, 110);
      plant(at.clone().add(new THREE.Vector3(18, 3, 66)), 0.5, 40);
      plant(at.clone().add(new THREE.Vector3(84, 3, 20)), 0.5, 40);
      treeAt = front.clone().setY(front.y + 72);
    }

    const fin = v(g.stations[STOPS_TO_COLUMBIA], 22);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(30, 3.4, 10, 32, Math.PI), std(0xfccc0a, { emissive: 0xfccc0a, emissiveIntensity: 0.35 }));
    arch.position.copy(fin);
    add(arch, new THREE.Vector3());
    arch.rotation.y = Math.PI / 2;
    // checkered flag
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 46, 6), std(0x2b2f33));
    pole.position.copy(fin).add(new THREE.Vector3(34, 23, 0));
    group.add(pole);
    const cv = document.createElement("canvas");
    cv.width = 64;
    cv.height = 40;
    const cx = cv.getContext("2d")!;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) {
      cx.fillStyle = (i + j) % 2 ? "#16181a" : "#ffffff";
      cx.fillRect(i * 8, j * 8, 8, 8);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    const flagGeo = new THREE.PlaneGeometry(22, 13, 10, 1);
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.8 }));
    flag.position.copy(fin).add(new THREE.Vector3(45, 40, 0));
    flag.castShadow = true;
    group.add(flag);
    const base = (flagGeo.attributes.position.array as Float32Array).slice();
    updaters.push((time, _, motion) => {
      if (!motion) return;
      const pa = flagGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < pa.length; i += 3) {
        const x = base[i] + 11; // 0 at the pole
        pa[i + 2] = Math.sin(time * 5 + x * 0.35) * 0.12 * x;
      }
      flagGeo.attributes.position.needsUpdate = true;
    });
  }


  /* ---------------- the East Side: the Met, the Guggenheim, the UN, Fifth Avenue's snowflake ---------------- */
  // The Met: a long Beaux-Arts front on Fifth Avenue (facing east, +x), paired columns,
  // three arches, the big banners and a fountain either side of the steps
  {
    const at = v(MET, SLAB);
    const stone = std(0xf1e8d8, { roughness: 0.8, emissive: 0xffd9a0, emissiveIntensity: 0 });
    const trimStone = std(0xe2d5bf, { roughness: 0.8, emissive: 0xffd9a0, emissiveIntensity: 0 });
    updaters.push((_, night) => {
      stone.emissiveIntensity = night * 0.32; // floodlit at night
      trimStone.emissiveIntensity = night * 0.4;
    });
    add(box(70, 24, 300, stone), at.clone().add(new THREE.Vector3(-14, 0, 0))); // the wings along the avenue
    add(box(84, 40, 120, stone), at.clone()); // the centre block
    add(box(88, 5, 124, trimStone, 40), at.clone()); // cornice
    add(box(56, 9, 92, trimStone, 45), at.clone()); // attic
    const sky = add(box(46, 4, 220, std(0xbfe2f5, { roughness: 0.2, metalness: 0.2 }), 24), at.clone().add(new THREE.Vector3(-30, 0, 0)));
    sky.receiveShadow = false;
    // three arched windows over the doors
    for (const z of [-26, 0, 26]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(8, 1.6, 6, 16, Math.PI), trimStone);
      arch.position.set(42.5, 26, z);
      arch.rotation.y = Math.PI / 2;
      add(arch, at.clone());
      add(box(1.5, 16, 16, std(0x6f7f95, { emissive: 0xffc46b, emissiveIntensity: 0 }), 10), at.clone().add(new THREE.Vector3(42.4, 0, z)));
    }
    // four pairs of columns
    const colGeo = new THREE.CylinderGeometry(2.1, 2.4, 34, 12);
    for (const z of [-40, -13, 13, 40]) {
      for (const dz of [-3, 3]) {
        const c = new THREE.Mesh(colGeo, std(0xffffff, { roughness: 0.7 }));
        c.position.set(47, 22, z + dz);
        add(c, at.clone());
      }
    }
    // the banners between the column pairs
    const bannerCols = [0xc8102e, 0x1d4e89, 0xe5a823];
    [-26.5, 0, 26.5].forEach((z, i) => {
      const banner = new THREE.Mesh(new THREE.BoxGeometry(0.8, 20, 8), std(bannerCols[i], { roughness: 0.7 }));
      banner.position.set(47.5, 20, z);
      add(banner, at.clone());
    });
    // wide steps
    for (let k = 0; k < 4; k++) add(box(8, 5 - k, 150 - k * 10, stone), at.clone().add(new THREE.Vector3(50 + (3 - k) * 4, 0, 0)));
    // fountains either side of the steps
    for (const z of [-100, 100]) {
      add(new THREE.Mesh(new THREE.CylinderGeometry(14, 15, 3, 24), trimStone), at.clone().add(new THREE.Vector3(66, 1.5, z)));
      const water = new THREE.Mesh(new THREE.CircleGeometry(12.5, 24), std(winter ? 0xe6f3fb : 0x7fd0f0, { roughness: 0.15 }));
      water.rotation.x = -Math.PI / 2;
      add(water, at.clone().add(new THREE.Vector3(66, 3.2, z)));
    }
    // a wreath over each door in December
    if (winter) {
      for (const z of [-26, 0, 26]) {
        const wreath = new THREE.Mesh(new THREE.TorusGeometry(4, 1.3, 6, 16), std(0x1f6b3a, { roughness: 0.8 }));
        wreath.position.set(44, 26, z);
        wreath.rotation.y = Math.PI / 2;
        add(wreath, at.clone());
        const bow = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), red);
        bow.position.set(44.6, 22.5, z);
        add(bow, at.clone());
      }
    }
    const anchor = new THREE.Object3D();
    anchor.position.copy(at).setY(at.y + 60);
    group.add(anchor);
    spots.push({ name: "🏛️ The Met", title: "The Metropolitan Museum of Art", obj: anchor, y: 0 });
  }

  // Guggenheim: a white spiral, wider at every turn, with a dark window band between
  {
    const at = v(GUGG, SLAB);
    const white = std(0xfbf8f1, { roughness: 0.55 });
    const band = std(0x3c4452, { emissive: 0xffd08a, emissiveIntensity: 0 });
    for (let k = 0; k < 4; k++) {
      const r0 = 17 + k * 3.2;
      add(new THREE.Mesh(new THREE.CylinderGeometry(r0 + 3, r0, 8, 36), white), at.clone().add(new THREE.Vector3(0, 4 + k * 10, 0)));
      add(new THREE.Mesh(new THREE.CylinderGeometry(r0 + 1.6, r0 + 1.6, 2, 36), band), at.clone().add(new THREE.Vector3(0, 9 + k * 10, 0)));
    }
    add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 3, 24), std(0xbfe2f5, { roughness: 0.2 })), at.clone().add(new THREE.Vector3(0, 42, 0)));
    add(box(26, 52, 22, std(0xe9e4da)), at.clone().add(new THREE.Vector3(-8, 0, -34)));
    updaters.push((_, night) => (band.emissiveIntensity = night * 1.4));
  }

  // United Nations: the green glass slab on the river, the domed General Assembly, the flags
  {
    const at = v(UN, SLAB);
    const glass = std(0x7fc3b0, { roughness: 0.2, metalness: 0.35, emissive: 0xffd9a0, emissiveIntensity: 0 });
    add(box(18, 150, 64, glass), at.clone());
    add(box(19, 150, 4, std(0xf2efe8), 0), at.clone().add(new THREE.Vector3(0, 0, -32)));
    add(box(19, 150, 4, std(0xf2efe8), 0), at.clone().add(new THREE.Vector3(0, 0, 32)));
    const ga = at.clone().add(new THREE.Vector3(-6, 0, 74));
    add(box(40, 22, 64, std(0xf2efe8)), ga.clone());
    const dome = new THREE.Mesh(new THREE.SphereGeometry(9, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(0xcfd6de, { roughness: 0.35, metalness: 0.4 }));
    add(dome, ga.clone().add(new THREE.Vector3(0, 22, 0)));
    const flagCols = [0xd62828, 0x1d4e89, 0xffd60a, 0x2a9d8f, 0xf77f00, 0x6a4c93, 0x06d6a0, 0xffffff, 0x3a86ff, 0xe63946];
    flagCols.forEach((c, i) => {
      const base = at.clone().add(new THREE.Vector3(-34, 0, -60 + i * 13));
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 26, 5), std(0xdfe3e8)), base.clone().add(new THREE.Vector3(0, 13, 0)));
      add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 5, 8), std(c, { roughness: 0.7 })), base.clone().add(new THREE.Vector3(0, 23, 4.2)));
    });
    updaters.push((_, night) => (glass.emissiveIntensity = night * 0.55));
  }

  // Fifth Avenue and 57th: the giant snowflake hanging over the street (December)
  if (winter) {
    const flake = new THREE.Group();
    const ice = new THREE.MeshBasicMaterial({ color: 0xdff3ff, toneMapped: false });
    for (let k = 0; k < 6; k++) {
      const arm = new THREE.Group();
      arm.rotation.z = (k * Math.PI) / 3;
      const spine = new THREE.Mesh(new THREE.BoxGeometry(1.4, 22, 1.4), ice);
      spine.position.y = 11;
      arm.add(spine);
      for (const [y, l] of [[9, 7], [15, 5]] as const) {
        for (const sgn of [-1, 1]) {
          const twig = new THREE.Mesh(new THREE.BoxGeometry(1, l, 1), ice);
          twig.position.set(sgn * l * 0.33, y + l * 0.36, 0);
          twig.rotation.z = -sgn * 0.85;
          arm.add(twig);
        }
      }
      flake.add(arm);
    }
    flake.add(new THREE.Mesh(new THREE.IcosahedronGeometry(3, 0), ice));
    // high above the avenue so it clears the Midtown towers
    flake.position.copy(v(g.at(40.7637, -73.9739), SLAB + 175));
    flake.scale.setScalar(2.2);
    group.add(flake);
    updaters.push((time, night, motion) => {
      if (motion) flake.rotation.y = time * 0.5;
      ice.color.setHex(0xdff3ff).multiplyScalar(0.9 + night * 1.6 + (motion ? 0.35 * Math.max(0, Math.sin(time * 2.2)) : 0));
    });
    spots.push({ name: "❄️ Fifth Ave snowflake", title: "The snowflake over Fifth Avenue", obj: flake, y: 26 });
  }

  // holiday lights along the East River esplanade (part of the same string as the trees)
  if (winter) {
    const shore = g.manhattan.slice(17, 30);
    const hues = [0xff3b3b, 0xffd23f, 0x46e07a, 0x3fa9ff, 0xffffff];
    let n = 0;
    for (let i = 0; i < shore.length - 1; i++) {
      const a = shore[i];
      const b = shore[i + 1];
      const steps = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / 11);
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const p = { x: a.x + (b.x - a.x) * t - 10, y: a.y + (b.y - a.y) * t };
        if (!inside(p, g.manhattan)) continue;
        bulbs.push({ p: v(p, SLAB + 4.5), h: 0.05 + (n % 7) * 0.02, c: hues[n % hues.length] });
        n++;
      }
    }
  }

  /* ---------------- tree lights (every tree's bulbs in one mesh) ---------------- */
  if (bulbs.length) {
    // bulbs are unlit (not shaded) so they glow through the bloom pass at night
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), bulbs.length);
    bulbs.forEach((b, i) => {
      m.compose(b.p, q, new THREE.Vector3(1, 1, 1));
      bulbMesh.setMatrixAt(i, m);
      bulbMesh.setColorAt(i, col.setHex(b.c));
    });
    group.add(bulbMesh);

    let litAt = 1.5; // the first lighting starts just after the map opens
    let flash = -10;
    let now = 0;
    lightTree = () => {
      litAt = now;
      flash = now;
    };
    const white = new THREE.Color(0xffffff);
    updaters.push((time, night, motion) => {
      now = time;
      // bottom to top over 2.5 s; with reduced motion they are simply on
      const sweep = motion ? (time - litAt) / 2.5 : 2;
      const fl = motion ? Math.max(0, 1 - (time - flash) / 1.2) : 0;
      const glow = 0.9 + night * 1.1;
      bulbs.forEach((b, i) => {
        const on = Math.min(1, Math.max(0, (sweep - b.h) * 6));
        const tw = motion ? 0.7 + 0.3 * Math.sin(time * 3.1 + i * 1.7) : 1;
        col.setHex(b.c).multiplyScalar(0.18 + on * tw * glow).lerp(white, fl * 0.8);
        bulbMesh.setColorAt(i, col);
      });
      bulbMesh.instanceColor!.needsUpdate = true;
      const starOn = Math.min(1, Math.max(0, (sweep - 1) * 4));
      for (const st of stars) {
        (st.material as THREE.MeshBasicMaterial).color.setHex(0xffd23f).multiplyScalar(0.35 + starOn * (1 + night * 1.4 + fl * 2));
        if (motion) st.rotation.y = time * 0.8;
      }
    });
  }

  /* ---------------- Santa and his reindeer, circling over Central Park (winter) ---------------- */
  if (winter) {
    const rig = new THREE.Group();
    // sleigh (faces +x)
    const gold = std(0xf2c14e, { metalness: 0.6, roughness: 0.3, emissive: 0xf2a91e, emissiveIntensity: 0.35 });
    const sleigh = new THREE.Mesh(new RoundedBoxGeometry(22, 9, 13, 3, 3), red);
    sleigh.position.set(0, 6.5, 0);
    const back = new THREE.Mesh(new RoundedBoxGeometry(5, 9, 13, 2, 2), red);
    back.position.set(-9, 13, 0);
    const trim = new THREE.Mesh(new RoundedBoxGeometry(23, 1.4, 13.8, 1, 0.6), gold);
    trim.position.set(0, 10.8, 0);
    rig.add(sleigh, back, trim);
    for (const z of [-5.5, 5.5]) {
      const runner = new THREE.Mesh(new THREE.BoxGeometry(26, 1, 1), gold);
      runner.position.set(1, 0.5, z);
      const curl = new THREE.Mesh(new THREE.TorusGeometry(3, 0.55, 6, 12, Math.PI), gold);
      curl.position.set(14, 3.5, z);
      curl.rotation.z = -Math.PI / 2;
      rig.add(runner, curl);
      for (const x of [-6, 6]) rig.add(limb(new THREE.Vector3(x, 1, z), new THREE.Vector3(x, 3, z), 0.5, 0.5, gold));
    }
    const sack = new THREE.Mesh(new THREE.SphereGeometry(5.4, 12, 10), std(0x9b6a3f, { roughness: 0.95 }));
    sack.position.set(-6, 15.5, 0);
    sack.scale.set(1, 1.15, 1);
    rig.add(sack);
    for (const [x, z, c] of [[-2, 4, 0x3fa9ff], [-3, -4.5, 0x46e07a]] as const) {
      const gift = new THREE.Mesh(new RoundedBoxGeometry(4, 4, 4, 1, 0.5), std(c));
      gift.position.set(x, 14, z);
      gift.rotation.y = 0.5;
      rig.add(gift);
    }
    // Santa
    const santa = new THREE.Group();
    santa.position.set(3, 11, 0);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.6, 8, 14), red);
    body.position.y = 4;
    const belt = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.6, 6, 18), std(0x1a1a1a));
    belt.position.y = 3.2;
    belt.rotation.x = Math.PI / 2;
    const face = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 10), std(0xf6d2b5));
    face.position.y = 10.2;
    const beard = new THREE.Mesh(new THREE.SphereGeometry(2.4, 12, 10), fur);
    beard.scale.set(0.9, 1.1, 1.05);
    beard.position.set(1.2, 8.8, 0);
    const hat = santaHat(2.5);
    hat.position.y = 12;
    for (const z of [-3.6, 3.6]) {
      santa.add(limb(new THREE.Vector3(0, 6.5, z), new THREE.Vector3(4.5, 4, z * 0.9), 1.2, 1, red));
      const mitt = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), std(0x1a1a1a));
      mitt.position.set(4.8, 3.9, z * 0.9);
      santa.add(mitt);
    }
    santa.add(body, belt, face, beard, hat);
    rig.add(santa);

    // reindeer: two pairs, then Rudolph in front
    const hide = std(0x8a5a33, { roughness: 0.9 });
    const antler = std(0xd8c3a0);
    const deer: { g: THREE.Group; ph: number }[] = [];
    const nose = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2020), toneMapped: false });
    const reindeer = (x: number, z: number, rudolph: boolean) => {
      const d = new THREE.Group();
      d.position.set(x, 4, z);
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(2.4, 6, 4, 10), hide);
      torso.rotation.z = Math.PI / 2;
      torso.position.y = 8;
      d.add(torso);
      for (const [lx, lz] of [[-3, -1.3], [-3, 1.3], [3, -1.3], [3, 1.3]]) d.add(limb(new THREE.Vector3(lx, 7, lz), new THREE.Vector3(lx + (lx > 0 ? 1.5 : -1.5), 1.5, lz), 0.7, 0.5, hide));
      d.add(limb(new THREE.Vector3(3.6, 9, 0), new THREE.Vector3(5.4, 13.6, 0), 1.3, 1, hide));
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.7, 12, 10), hide);
      head.scale.set(1.45, 1, 0.95);
      head.position.set(6.4, 14.4, 0);
      const snout = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), rudolph ? nose : std(0x2b1d14));
      snout.position.set(8.7, 14.1, 0);
      d.add(head, snout);
      for (const s of [-1, 1]) {
        d.add(limb(new THREE.Vector3(5.8, 15.6, s * 0.8), new THREE.Vector3(5, 19.5, s * 2.4), 0.35, 0.3, antler));
        d.add(limb(new THREE.Vector3(5.3, 18, s * 1.8), new THREE.Vector3(6.6, 19.4, s * 2), 0.28, 0.24, antler));
      }
      const tail = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), fur);
      tail.position.set(-5.4, 9, 0);
      d.add(tail);
      d.traverse((o) => (o.castShadow = true));
      rig.add(d);
      deer.push({ g: d, ph: x * 0.4 + z });
      return d;
    };
    const team = [reindeer(24, -4.5, false), reindeer(24, 4.5, false), reindeer(38, -4.5, false), reindeer(38, 4.5, false), reindeer(53, 0, true)];
    // gold reins from the sleigh to every harness
    const reins: number[] = [];
    for (const d of team) reins.push(12, 10, 0, d.position.x + 3.6, d.position.y + 8.6, d.position.z);
    const reinGeo = new THREE.BufferGeometry();
    reinGeo.setAttribute("position", new THREE.Float32BufferAttribute(reins, 3));
    rig.add(new THREE.LineSegments(reinGeo, new THREE.LineBasicMaterial({ color: 0xf2c14e })));
    rig.traverse((o) => (o.castShadow = true));
    // a string of bulbs along the sleigh's rim
    const rimHues = [0xff3b3b, 0xffd23f, 0x46e07a, 0x3fa9ff, 0xffffff];
    const rimMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: rimHues[i % rimHues.length], toneMapped: false });
      rimMats.push(mat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.75, 6, 5), mat);
      const k = (i % 7) / 6;
      bulb.position.set(-10.5 + k * 21, 11.8, i < 7 ? 7.2 : -7.2);
      rig.add(bulb);
    }
    rig.scale.setScalar(2.3);
    group.add(rig);
    spots.push({ name: "🎅 Santa", title: "Santa and his reindeer over Central Park", obj: rig, y: 34 });

    // a trail of glittering stars behind the sleigh, and a soft glow around it
    const star = document.createElement("canvas");
    star.width = star.height = 64;
    const sx = star.getContext("2d")!;
    const grad = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.18, "rgba(255,255,255,0.85)");
    grad.addColorStop(0.45, "rgba(255,255,255,0.18)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    sx.fillStyle = grad;
    sx.fillRect(0, 0, 64, 64);
    sx.fillStyle = "rgba(255,255,255,0.9)";
    sx.fillRect(30.5, 2, 3, 60);
    sx.fillRect(2, 30.5, 60, 3);
    const starTex = new THREE.CanvasTexture(star);
    const N = 170;
    const tp = new Float32Array(N * 3);
    const tc = new Float32Array(N * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute("position", new THREE.BufferAttribute(tp, 3));
    trailGeo.setAttribute("color", new THREE.BufferAttribute(tc, 3));
    const trail = new THREE.Points(
      trailGeo,
      new THREE.PointsMaterial({ size: 16, map: starTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    );
    trail.frustumCulled = false;
    group.add(trail);
    const sr = rng(77);
    const glitterHues = [0xfff1b8, 0xffd23f, 0xffffff, 0xcfe9ff, 0xffb3c7];
    const sparks = Array.from({ length: N }, () => ({
      lag: Math.pow(sr(), 1.35),
      dx: (sr() - 0.5) * 22,
      dy: (sr() - 0.5) * 18,
      ph: sr() * Math.PI * 2,
      c: new THREE.Color(glitterHues[Math.floor(sr() * glitterHues.length)]),
    }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color: 0xffe6a8, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    halo.scale.setScalar(90);
    group.add(halo);
    const tmp = new THREE.Color();

    // a loop around the park, banking into the turns
    const pk = g.park;
    const south = pk.reduce((a, p) => (p.y > a.y ? p : a));
    const north = pk.reduce((a, p) => (p.y < a.y ? p : a));
    const c = v({ x: (south.x + north.x) / 2, y: (south.y + north.y) / 2 }, 0);
    const len = Math.hypot(north.x - south.x, north.y - south.y);
    const u = new THREE.Vector3(north.x - south.x, 0, north.y - south.y).normalize();
    const w = new THREE.Vector3(-u.z, 0, u.x);
    const A = len * 0.42;
    const B = 190;
    const at = (t: number) => c.clone().addScaledVector(u, Math.cos(t) * A).addScaledVector(w, Math.sin(t) * B);
    updaters.push((time, night, motion) => {
      const t = motion ? time * ((Math.PI * 2) / 46) : 1.2;
      const p = at(t);
      const ahead = at(t + 0.02);
      rig.position.copy(p).setY(170 + (motion ? Math.sin(time * 1.6) * 8 : 0));
      rig.rotation.set(0, Math.atan2(-(ahead.z - p.z), ahead.x - p.x), 0);
      rig.rotateX(-0.18); // lean into the curve
      for (const d of deer) d.g.position.y = 4 + (motion ? Math.sin(time * 6 + d.ph) * 1.4 : 0);
      nose.color.setHex(0xff2020).multiplyScalar(1 + night * 2 + (motion ? 0.6 * Math.max(0, Math.sin(time * 4)) : 0));
      rimMats.forEach((mm, i) => mm.color.setHex(rimHues[i % rimHues.length]).multiplyScalar(motion ? 0.6 + 1.4 * Math.max(0, Math.sin(time * 5 + i * 1.3)) : 1.4));
      halo.position.copy(rig.position).setY(rig.position.y + 22);
      (halo.material as THREE.SpriteMaterial).opacity = 0.35 + night * 0.35 + (motion ? 0.12 * Math.sin(time * 3) : 0);
      // the stars sit where the sleigh was a moment ago, falling and fading as they age
      for (let i = 0; i < N; i++) {
        const sp = sparks[i];
        const tt = t - 0.05 - sp.lag * 0.9;
        const pp = at(tt);
        const side = w.clone().multiplyScalar(sp.dx);
        tp[i * 3] = pp.x + side.x;
        tp[i * 3 + 1] = rig.position.y + 16 + sp.dy - sp.lag * 46;
        tp[i * 3 + 2] = pp.z + side.z;
        const tw = motion ? 0.45 + 0.55 * Math.max(0, Math.sin(time * 9 + sp.ph)) : 0.8;
        tmp.copy(sp.c).multiplyScalar((1 - sp.lag) * tw * (1.1 + night * 1.4));
        tc[i * 3] = tmp.r;
        tc[i * 3 + 1] = tmp.g;
        tc[i * 3 + 2] = tmp.b;
      }
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.color.needsUpdate = true;
    });
  }

  /* ---------------- ferry ---------------- */
  {
    const ferry = new THREE.Group();
    const hull = new THREE.Mesh(new RoundedBoxGeometry(64, 10, 22, 3, 4), std(0xff8a1f));
    hull.position.y = 3;
    const cabin = new THREE.Mesh(new RoundedBoxGeometry(40, 10, 16, 2, 3), std(0xffffff));
    cabin.position.y = 13;
    const bridge = new THREE.Mesh(new RoundedBoxGeometry(16, 7, 12, 2, 2), std(0xffffff));
    bridge.position.y = 21;
    for (const mm of [hull, cabin, bridge]) {
      mm.castShadow = true;
      ferry.add(mm);
    }
    group.add(ferry);
    const a = v(g.at(40.689, -74.03), -2);
    const b = v(g.at(40.7004, -74.0115), -2);
    a.x -= 120;
    a.z += 260;
    updaters.push((time, _, motion) => {
      const k = motion ? 0.5 + 0.5 * Math.sin(time * 0.12) : 0.5;
      ferry.position.lerpVectors(a, b, k);
      ferry.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x) + (Math.cos(time * 0.12) < 0 ? Math.PI : 0);
      ferry.position.y = -2 + Math.sin(time * 1.4) * 0.6;
    });
  }

  /* ---------------- clouds (they cast soft shadows on the city) ---------------- */
  {
    const cr = rng(9);
    const puff = new THREE.IcosahedronGeometry(1, 2);
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.92, flatShading: true });
    const clouds: { g: THREE.Group; x: number; z: number; sp: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Group();
      const n = 4 + Math.floor(cr() * 3);
      for (let k = 0; k < n; k++) {
        const s = 28 + cr() * 30;
        const p = new THREE.Mesh(puff, cloudMat);
        p.scale.set(s * 1.3, s * 0.8, s);
        p.position.set((k - n / 2) * 34 + cr() * 14, cr() * 12, cr() * 30 - 15);
        c.add(p);
      }
      const x = (cr() - 0.5) * g.width * 1.2;
      const z = (cr() - 0.5) * g.height;
      c.position.set(x, 1050 + cr() * 250, z);
      group.add(c);
      clouds.push({ g: c, x, z, sp: 6 + cr() * 8 });
    }
    updaters.push((time, night, motion) => {
      cloudMat.opacity = 0.78 - night * 0.4;
      for (const c of clouds) {
        const x = motion ? ((c.x + time * c.sp + g.width) % (g.width * 1.4)) - g.width * 0.7 : c.x;
        c.g.position.x = x;
      }
    });
  }

  return {
    group,
    update: (time, night, motion) => {
      for (const u of updaters) u(time, night, motion);
    },
    treeAt,
    lightTree: () => lightTree(),
    spots,
  };
}

export { distToLine };
