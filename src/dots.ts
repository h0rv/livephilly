import { BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial, Vector3, type Camera } from "three";
import { under, type Live } from "./live";
import { height, KINDS } from "./fleet";

const MAX = 900, C = new Color(), P = new Vector3();
export function dots(ratio: () => number) {
  const pos = new BufferAttribute(new Float32Array(MAX * 3), 3), tint = new BufferAttribute(new Float32Array(MAX * 4), 4), g = new BufferGeometry();
  g.setAttribute("position", pos); g.setAttribute("tint", tint);
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: NormalBlending, uniforms: { uSize: { value: 1 } },
    vertexShader: `attribute vec4 tint; varying vec4 vC; uniform float uSize; void main(){ vC=tint; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); gl_Position.z+=projectionMatrix[3][2]*45./max(gl_Position.w,1.); gl_PointSize=uSize*mix(6.,9.,tint.a); }`,
    fragmentShader: `varying vec4 vC; void main(){ float r=length(gl_PointCoord-.5)*2., e=fwidth(r); float a=1.-smoothstep(1.-e*1.5,1.,r), core=1.-smoothstep(.62-e,.62+e,r); gl_FragColor=vec4(mix(vec3(.93,.91,.86),vC.rgb,core),a*vC.a); }`,
  });
  const points = new Points(g, m); points.frustumCulled = false; points.renderOrder = 7;
  return {
    points,
    draw(live: Live, camera: Camera, follow: string | null, on: ReadonlyMap<string, boolean>, clear: number) {
      let n = 0;
      m.uniforms.uSize!.value = ratio();
      for (const v of live.vehicles.values()) {
        if (n >= MAX || !on.get(v.kind) || v.kind === "plane" || (under(v) && !on.get("lines"))) continue;
        if (!on.get("markers") && v.id !== follow) continue;
        const markerOnly = !v.path && (v.kind === "amtrak" || v.kind === "rail");
        const y = height(v) + 8.6, d = camera.position.distanceTo(P.set(v.x, y, v.z)), a = (markerOnly ? 1 : Math.min(1, Math.max(0, (d - 800) / 500))) * Math.min(1, Math.max(0, (8800 - d) / 3500)) * (v.show ?? 1) * clear, mine = v.id === follow && d > 300;
        if (a < 0.02 && !mine) continue;
        C.set(v.color); if (C.r * 0.3 + C.g * 0.59 + C.b * 0.11 < 0.09) C.set(KINDS[v.kind].color); pos.setXYZ(n, v.x, y, v.z); tint.setXYZW(n++, C.r, C.g, C.b, mine ? 1 : a);
      }
      g.setDrawRange(0, n); pos.needsUpdate = tint.needsUpdate = true;
    },
  };
}
