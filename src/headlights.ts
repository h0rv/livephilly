import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import { U } from "./materials";
import type { Traffic } from "./traffic";

const MAX = 5400;
export function headlights(ratio: () => number) {
  const pos = new BufferAttribute(new Float32Array(MAX * 3), 3), way = new BufferAttribute(new Float32Array(MAX * 3), 3), g = new BufferGeometry();
  g.setAttribute("position", pos); g.setAttribute("way", way);
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uSize: { value: 1 }, uNight: U.uNight },
    vertexShader: `attribute vec3 way; varying vec3 vC; uniform float uSize,uNight;
      void main(){ vec3 to=cameraPosition-position; float d=length(to), f=dot(normalize(to.xz+1e-4),way.xy);
        vec3 c=mix(vec3(1.,.07,.03)*.75,vec3(1.,.86,.62),smoothstep(-.25,.25,f));
        float px=uSize*3000./d; vC=c*uNight*way.z*smoothstep(130.,420.,d)*(.55+.45*abs(f))*clamp(px/uSize*.7,.55,1.)*2.6;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); gl_Position.z+=projectionMatrix[3][2]*mix(4.,26.,smoothstep(300.,1200.,d))/max(gl_Position.w,1.);
        gl_PointSize=clamp(px,2.3*uSize,5.*uSize); }`,
    fragmentShader: `varying vec3 vC; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vC*pow(max(1.-r,0.),1.3)*1.7,1.); }`,
  });
  const points = new Points(g, m); points.frustumCulled = false; points.renderOrder = 7;
  return {
    points,
    draw(traffic: Traffic | null, shown: boolean) {
      points.visible = !!traffic && shown && U.uNight.value > 0.02;
      if (!points.visible) return;
      let n = 0;
      m.uniforms.uSize!.value = ratio();
      for (const c of traffic!.cars) { if (n >= MAX) break; const s = Math.sin(c.heading), k = Math.cos(c.heading); pos.setXYZ(n, c.x, c.y + 1.1, c.z); way.setXYZ(n++, s, -k, c.show); }
      g.setDrawRange(0, n); pos.needsUpdate = way.needsUpdate = true;
    },
  };
}
