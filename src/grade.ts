import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

export const gradePass = () => new ShaderPass({
  name: "Grade",
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse;
    void main(){
      gl_FragColor=texture2D(tDiffuse,vUv);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec4 here=gl_FragColor; vec3 c=mix(vec3(dot(here.rgb,vec3(.3,.59,.11))),here.rgb,1.02); c=mix(c,c*c*(3.-2.*c),.16);
      c+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/200.;
      gl_FragColor=vec4(clamp(c,0.,1.),here.a); }`,
});
