import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Points, ShaderMaterial, Vector3, type Scene } from "three";

const SPARKS = 220, SHELLS = 12;
export function fireworks(scene: Scene, ratio: () => number) {
  const dir = new Float32Array(SPARKS * 3);
  for (let i = 0; i < SPARKS; i++) { const y = 1 - (2 * (i + 0.5)) / SPARKS, r = Math.sqrt(1 - y * y), a = i * 2.39996, s = 0.86 + Math.random() * 0.22; dir.set([Math.cos(a) * r * s, y * s, Math.sin(a) * r * s], i * 3); }
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(dir, 3));
  const shells = Array.from({ length: SHELLS }, () => {
    const m = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uAt: { value: new Vector3() }, uT: { value: 9 }, uR: { value: 60 }, uC: { value: new Color() }, uPx: { value: 1 } },
      vertexShader: "uniform vec3 uAt; uniform float uT,uR,uPx; varying float vA; void main(){ float rise=min(uT,0.),b=max(uT,0.),e=1.-exp(-b*2.4); vec3 p=uAt+position*uR*e; p.y+=rise*130.-b*b*7.; vA=uT<0.?.012:exp(-b*1.15)*(b>1.1?.55+.45*sin(uT*34.+position.x*90.):1.); vec4 v=viewMatrix*vec4(p,1.); gl_PointSize=clamp(uPx*2600./-v.z,1.5,9.)*(uT<0.?.6:1.); gl_Position=projectionMatrix*v; }",
      fragmentShader: "uniform vec3 uC; uniform float uT; varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(mix(uC,vec3(1.,.95,.85),exp(-max(uT,0.)*5.))*pow(max(1.-r,0.),1.5)*vA*3.,1.); }" });
    const p = new Points(g, m); p.frustumCulled = false; p.visible = false; p.renderOrder = 21; scene.add(p);
    return p;
  });
  const shows: { at: Vector3; colors: string[]; until: number; next: number }[] = [];
  return {
    launch(x: number, y: number, z: number, colors: string[], seconds = 16) { shows.push({ at: new Vector3(x, y, z), colors, until: performance.now() + seconds * 1000, next: 0 }); },
    get busy() { return shows.length > 0; },
    step(dt: number) {
      const t = performance.now();
      for (let i = shows.length; i--;) {
        const s = shows[i]!;
        if (t > s.until) { shows.splice(i, 1); continue; }
        if (t < s.next) continue;
        const p = shells.find((q) => !q.visible); s.next = t + 260 + Math.random() * 700;
        if (!p) continue;
        const u = p.material.uniforms; p.visible = true; u.uT!.value = -1.1; u.uR!.value = 45 + Math.random() * 45; u.uPx!.value = ratio();
        (u.uC!.value as Color).set(s.colors[Math.floor(Math.random() * s.colors.length)]!); (u.uAt!.value as Vector3).copy(s.at).add(new Vector3((Math.random() - 0.5) * 220, 150 + Math.random() * 110, (Math.random() - 0.5) * 220));
      }
      for (const p of shells) if (p.visible) { p.material.uniforms.uT!.value += dt; if (p.material.uniforms.uT!.value > 3.6) p.visible = false; }
    },
  };
}
