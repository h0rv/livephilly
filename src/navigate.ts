import { MathUtils, Spherical, Vector3, type PerspectiveCamera } from "three";
import type { MapControls } from "three/addons/controls/MapControls.js";

type Move = "zoom" | "turn" | "tilt" | "x" | "z";
const KEYS: Record<string, [Move, number]> = { ArrowUp: ["z", -1], ArrowDown: ["z", 1], ArrowLeft: ["x", -1], ArrowRight: ["x", 1], w: ["z", -1], s: ["z", 1], a: ["x", -1], d: ["x", 1], q: ["turn", 1], e: ["turn", -1], r: ["tilt", -1], f: ["tilt", 1], "+": ["zoom", -1], "=": ["zoom", -1], "-": ["zoom", 1] };
const BUTTONS: [string, string, string, Move, number][] = [["in", "+", "Zoom in", "zoom", -1], ["out", "−", "Zoom out", "zoom", 1], ["left", "↺", "Turn left", "turn", 1], ["right", "↻", "Turn right", "turn", -1], ["up", "▲", "Look from above", "tilt", -1], ["down", "▼", "Look from the side", "tilt", 1]];

export function navigation(camera: PerspectiveCamera, controls: MapControls, canvas: HTMLElement, onUse: () => void) {
  const held = new Map<string, [Move, number]>(), speed: Record<Move, number> = { zoom: 0, turn: 0, tilt: 0, x: 0, z: 0 }, ball = new Spherical(), arm = new Vector3(), side = new Vector3();
  let north = false;
  const box = document.getElementById("nav")!, compass = document.createElement("button"), needle = document.createElement("span");
  compass.ariaLabel = compass.title = "Face north"; needle.className = "needle"; needle.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 2l4.5 10h-9z" fill="#f2bf4b"/><path d="M12 22l-4.5-10h9z" fill="currentColor" opacity=".45"/></svg>`; compass.append(needle); compass.onclick = () => { north = true; onUse(); }; box.append(compass);
  for (const [id, text, label, move, dir] of BUTTONS) {
    const b = document.createElement("button"); b.textContent = text; b.ariaLabel = b.title = label; b.dataset.nav = id;
    const start = () => { held.set(id, [move, dir]); north = false; onUse(); }, stop = () => { setTimeout(() => held.delete(id), 160); };
    b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); start(); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = stop;
    b.onclick = (e) => { if (e.detail === 0) { start(); stop(); } };
    box.append(b);
  }
  addEventListener("keydown", (e) => {
    const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!k || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input,select,textarea,[role=dialog]")) return;
    if (e.key.startsWith("Arrow")) e.preventDefault();
    held.set(e.code, k); north = false; onUse();
  });
  addEventListener("keyup", (e) => held.delete(e.code)); addEventListener("blur", () => held.clear());
  canvas.addEventListener("pointerdown", () => { north = false; }); canvas.addEventListener("wheel", () => { north = false; }, { passive: true });

  return (dt: number, free: boolean) => {
    const want: Record<Move, number> = { zoom: 0, turn: 0, tilt: 0, x: 0, z: 0 };
    if (free) for (const [m, d] of held.values()) want[m] += d;
    for (const m of Object.keys(speed) as Move[]) speed[m] += (want[m] - speed[m]) * (1 - Math.exp(-dt * 9));
    arm.copy(camera.position).sub(controls.target); ball.setFromVector3(arm);
    needle.style.transform = `rotate(${ball.theta}rad)`;
    if (!free) return;
    if (north) { ball.theta = Math.atan2(Math.sin(ball.theta), Math.cos(ball.theta)); speed.turn = 0; ball.theta *= Math.exp(-dt * 5); if (Math.abs(ball.theta) < 0.002) { ball.theta = 0; north = false; } }
    else if (Object.values(speed).every((v) => Math.abs(v) < 1e-3)) return;
    ball.theta += speed.turn * dt * 1.1;
    ball.phi = MathUtils.clamp(ball.phi + speed.tilt * dt * 0.8, 0.05, 1.5);
    ball.radius = MathUtils.clamp(ball.radius * Math.exp(speed.zoom * dt * 1.3), controls.minDistance, controls.maxDistance);
    side.set(speed.x * Math.cos(ball.theta) + speed.z * Math.sin(ball.theta), 0, speed.z * Math.cos(ball.theta) - speed.x * Math.sin(ball.theta)).multiplyScalar(ball.radius * dt * 0.75);
    controls.target.add(side); camera.position.setFromSpherical(ball).add(controls.target);
  };
}
