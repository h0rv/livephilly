import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Group, Matrix4, Mesh, Points, PointsMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { toXZ } from "./live";
import { meshMaterial } from "./materials";

const [ax, az] = toXZ(-75.1377, 39.95355), [bx, bz] = toXZ(-75.1316, 39.9525);
const span = Math.hypot(bx - ax, bz - az);
const deckY = (s: number) => (s < -219 ? Math.max(1.5, 39 * (1 - (-219 - s) / 780)) : s > span + 219 ? Math.max(1.5, 39 * (1 - (s - span - 219) / 780)) : 39 + 5 * (1 - ((s - span / 2) / (span / 2 + 219)) ** 2));
export function onBridge(x: number, z: number) {
  const ux = (bx - ax) / span, uz = (bz - az) / span, s = (x - ax) * ux + (z - az) * uz, o = Math.abs((z - az) * ux - (x - ax) * uz);
  return o < 60 && s > -960 && s < span + 960 ? deckY(s) + 1.4 : 0;
}

export function benFranklinBridge() {
  const len = Math.hypot(bx - ax, bz - az), dir = new Vector3(bx - ax, 0, bz - az).normalize(), side = new Vector3(-dir.z, 0, dir.x);
  const at = (s: number, o: number, y: number) => new Vector3(ax, y, az).addScaledVector(dir, s).addScaledVector(side, o);
  const beam = (a: Vector3, b: Vector3, w: number, h: number) => {
    const d = b.clone().sub(a), g = new BoxGeometry(w, h, d.length() + 0.4);
    g.applyMatrix4(new Matrix4().lookAt(b, a, new Vector3(0, 1, 0)).setPosition(a.clone().add(b).multiplyScalar(0.5)));
    return g;
  };
  const cableY = (s: number) => (s >= 0 && s <= len ? 54 + 62 * ((2 * s) / len - 1) ** 2 : s < 0 ? 116 + (s / 219) * 74 : 116 - ((s - len) / 219) * 74);
  const steel: BufferGeometry[] = [], stone: BufferGeometry[] = [], lights: number[] = [];
  for (let s = -999; s < len + 999; s += 27) {
    steel.push(beam(at(s, 0, deckY(s)), at(s + 27, 0, deckY(s + 27)), 38, 3));
    if (s < -219 || s > len + 219) { if (deckY(s) > 7) for (const o of [-13, 13]) stone.push(beam(at(s, o, 0), at(s, o, deckY(s) - 1).add(new Vector3(0.01, 0, 0)), 4, 4)); }
    else for (const o of [-18, 18]) steel.push(beam(at(s, o, deckY(s) + 4), at(Math.min(s + 27, len + 219), o, deckY(Math.min(s + 27, len + 219)) + 4), 0.8, 7));
  }
  for (const o of [-18, 18]) for (let s = -219; s < len + 219; s += 13.4) {
    const e = Math.min(s + 13.4, len + 219);
    steel.push(beam(at(s, o, cableY(s)), at(e, o, cableY(e)), 1.4, 1.4));
    if (cableY(s) > deckY(s) + 3) steel.push(beam(at(s, o, deckY(s)), at(s, o, cableY(s)).add(new Vector3(0.01, 0, 0)), 0.35, 0.35));
    lights.push(...at(s, o, cableY(s) + 1.5).toArray());
  }
  for (const s of [0, len]) {
    for (const o of [-18, 18]) steel.push(beam(at(s, o, 4), at(s, o * 0.93, 118), 6, 7));
    for (const y of [28, 62, 88, 114]) steel.push(beam(at(s, -18, y), at(s, 18, y), 4, 5));
    for (const [y0, y1] of [[64, 86], [90, 112]] as const) { steel.push(beam(at(s, -17, y0), at(s, 17, y1), 1.8, 1.8), beam(at(s, 17, y0), at(s, -17, y1), 1.8, 1.8)); }
    stone.push(beam(at(s - 11, 0, 3), at(s + 11, 0, 3), 52, 9));
  }
  for (const s of [-219, len + 219]) stone.push(beam(at(s - 24, 0, 19), at(s + 24, 0, 19), 48, 40));
  const g = new Group();
  const a = new Mesh(mergeGeometries(steel)!, meshMaterial("#4f86ae", 0.03)), b = new Mesh(mergeGeometries(stone)!, meshMaterial("#a89c86", 0.04));
  a.castShadow = b.castShadow = a.receiveShadow = b.receiveShadow = true;
  const lg = new BufferGeometry();
  lg.setAttribute("position", new Float32BufferAttribute(lights, 3));
  const bulbs = new Points(lg, new PointsMaterial({ color: new Color(1.6, 2.2, 3.4), size: 3.2, transparent: true, depthWrite: false }));
  g.add(a, b, bulbs);
  return { group: g, bulbs };
}
