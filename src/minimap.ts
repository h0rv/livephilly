import { Vector3, type PerspectiveCamera } from "three";
import type { MapControls } from "three/addons/controls/MapControls.js";
import { KINDS } from "./fleet";
import { under, type Live } from "./live";
import picture from "./minimap.webp";

const X = -5600, Z = -4700, SPAN = 11400;

export function minimap(camera: PerspectiveCamera, controls: MapControls, go: (x: number, z: number) => void) {
  const box = document.getElementById("mini") as HTMLCanvasElement, g = box.getContext("2d")!, side = 164, k = side / SPAN;
  const scale = Math.min(2, devicePixelRatio); box.width = box.height = side * scale; g.scale(scale, scale);
  const photo = new Image(); photo.src = picture;
  const ray = new Vector3(), px = (x: number) => (x - X) * k, pz = (z: number) => (z - Z) * k;
  const jump = (e: PointerEvent) => { const r = box.getBoundingClientRect(); go(X + ((e.clientX - r.left) / r.width) * SPAN, Z + ((e.clientY - r.top) / r.height) * SPAN); };
  box.onpointerdown = (e) => { box.setPointerCapture(e.pointerId); jump(e); };
  box.onpointermove = (e) => { if (e.buttons) jump(e); };

  return (live: Live | null, on: ReadonlyMap<string, boolean>) => {
    if (!box.offsetParent && getComputedStyle(box).display === "none") return;
    g.clearRect(0, 0, side, side);
    if (photo.complete && photo.naturalWidth) g.drawImage(photo, 0, 0, side, side);
    g.fillStyle = "rgb(19 26 36/.12)"; g.fillRect(0, 0, side, side);
    for (const v of live?.vehicles.values() ?? []) {
      if (!on.get(v.kind) || (under(v) && !on.get("lines"))) continue;
      const big = v.kind !== "bus" && v.kind !== "trolley", r = big ? 1.5 : 0.8;
      g.fillStyle = big ? (v.kind === "plane" ? "#fff" : "#8cc8ff") : "#ffb3a6"; if (KINDS[v.kind]) g.fillRect(px(v.x) - r, pz(v.z) - r, r * 2, r * 2);
    }
    const reach = Math.max(900, controls.getDistance() * 2.2);
    g.beginPath(); g.moveTo(px(camera.position.x), pz(camera.position.z));
    for (const s of [-1, 1]) {
      ray.set(s, -0.2, 0.5).unproject(camera).sub(camera.position); const l = Math.hypot(ray.x, ray.z) || 1;
      g.lineTo(px(camera.position.x + (ray.x / l) * reach), pz(camera.position.z + (ray.z / l) * reach));
    }
    g.closePath(); g.fillStyle = "rgb(242 193 78/.26)"; g.fill(); g.strokeStyle = "#f2c14e"; g.lineWidth = 1.2; g.stroke();
    g.beginPath(); g.arc(px(camera.position.x), pz(camera.position.z), 2.6, 0, 7); g.fillStyle = "#f2c14e"; g.fill();
  };
}
