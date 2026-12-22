import { BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial, type PerspectiveCamera, type Vector3 } from "three";
import { U } from "./materials";
import type { Traffic } from "./traffic";

type Controls = { target: Vector3 };
const DONE = 1e6;

// Streets draw first, then the city rises outward, never past a block that has not loaded.
export function intro(camera: PerspectiveCamera, controls: Controls, skip: boolean) {
  const body = document.body, bar = document.getElementById("progress")!, from = camera.position.clone(), started = performance.now();
  U.uCenter.value.set(controls.target.x, controls.target.z);
  let on = !skip, drawn = 0, rise = 0, streets = 0, hurry = false, glide = true, settled = 0, shown = 0;
  let lines: LineSegments<BufferGeometry, ShaderMaterial> | null = null;
  const place = (u: number) => { const e = 1 - (1 - u) ** 3, k = 1.3 - 0.3 * e; camera.position.copy(from).sub(controls.target).multiplyScalar(k).add(controls.target); };
  const finish = () => { on = false; U.uRise.value = DONE; body.classList.remove("intro"); lines?.removeFromParent(); lines?.geometry.dispose(); lines?.material.dispose(); lines = null; };
  if (on) { U.uRise.value = 0; place(0); for (const e of ["pointerdown", "wheel", "keydown"]) addEventListener(e, () => { hurry = true; glide = false; }, { once: true, passive: true }); }
  else finish();
  return {
    get on() { return on; },
    get live() { return on ? Math.min(1, Math.max(0, (rise - 5000) / 5000)) : 1; },
    get text() { return rise > 5000 ? "Finding the buses and trains" : rise > 0 ? "Raising the city" : streets ? `Drawing ${streets.toLocaleString("en-US")} streets` : "Loading the city"; },
    finish,
    streets(traffic: Traffic) {
      if (!on) return null;
      const { position, weight, count } = traffic.outline(), g = new BufferGeometry();
      streets = count; g.setAttribute("position", new BufferAttribute(position, 3)); g.setAttribute("weight", new BufferAttribute(weight, 1));
      lines = new LineSegments(g, new ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { uCenter: U.uCenter, uRise: U.uRise, uNight: U.uNight, uDrawn: { value: 0 } },
        vertexShader: `attribute float weight; varying float vA,vW; uniform vec2 uCenter; uniform float uRise,uDrawn;
          void main(){ float d=distance(position.xz,uCenter); vW=weight; vA=smoothstep(d-60.,d+500.,uDrawn)*smoothstep(uRise-250.,uRise+50.,d); gl_Position=projectionMatrix*viewMatrix*vec4(position+vec3(0.,2.,0.),1.); }`,
        fragmentShader: `varying float vA,vW; uniform float uNight; void main(){ vec3 day=mix(vec3(.30,.33,.36),vec3(.10,.13,.17),vW), dark=mix(vec3(.30,.32,.36),vec3(1.15,.74,.28),vW); gl_FragColor=vec4(mix(day,dark,uNight),vA*mix(.30,.95,vW)); }`,
      }));
      lines.frustumCulled = false; lines.renderOrder = 101;
      return lines;
    },
    step(dt: number, city: { ready: number; total: number; reach: number } | null) {
      if (!on) return;
      const age = (performance.now() - started) / 1000;
      if (lines) { drawn += dt * (2200 + drawn * 1.3) * (hurry ? 3 : 1); lines.material.uniforms.uDrawn!.value = drawn; }
      const late = age > 25;
      if (city && (drawn > 7000 || late || hurry)) rise = Math.min(rise + dt * (900 + rise * 0.95) * (hurry ? 2.5 : 1), Math.max(rise, late ? DONE : city.reach));
      U.uRise.value = rise;
      if (glide && rise > 0) { settled = Math.min(1, settled + dt / 5); place(settled); } else if (glide) place(0);
      shown = Math.max(shown, Math.min(1, (drawn > 0 ? 0.12 : 0.04) + (city?.total ? 0.88 * (city.ready / city.total) : 0)));
      bar.style.transform = `scaleX(${shown})`;
      if (rise > 10000) body.classList.remove("intro");
      if (rise > 16000 && (settled === 1 || !glide)) finish();
    },
  };
}
