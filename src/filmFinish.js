import {Camera,FramebufferTexture,Mesh,PlaneGeometry,Scene,ShaderMaterial,Vector2,Vector3,LinearFilter} from 'three'

// Copy the display-referred framebuffer once. The labelling, gizmos and
// shot overlays outside the canvas are unaffected by the lens simulation.
export function filmFinish(renderer){
 const size=new Vector2(),scene=new Scene(),camera=new Camera()
 const uniforms={frame:{value:null},clock:{value:0},grain:{value:0},vig:{value:0},
  bend:{value:0},mono:{value:0},tint:{value:new Vector3(1,1,1)}}
 const m=new ShaderMaterial({uniforms,depthWrite:false,depthTest:false,toneMapped:false,
  vertexShader:`varying vec2 st;
    void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`varying vec2 st;
   uniform sampler2D frame;
   uniform float clock,grain,vig,bend,mono;
   uniform vec3 tint;
   void main(){
    vec2 d=st-.5;
    float r2=dot(d,d);
    vec2 uv=.5+d*(1.+bend*r2)/(1.+.5*max(0.,bend));
    vec4 px=texture2D(frame,uv);
    vec3 rgb=mix(px.rgb,vec3(dot(px.rgb,vec3(.2126,.7152,.0722))),mono);
    rgb*=tint*(1.-vig*r2);
    vec3 q=fract(vec3(gl_FragCoord.xy,clock)*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    float n=fract((q.x+q.y)*q.z)-.5;
    rgb+=grain*.13*n*px.a;
    gl_FragColor=vec4(clamp(rgb,vec3(0.),vec3(px.a)),px.a);
   }`})
 const plane=new Mesh(new PlaneGeometry(2,2),m)
 plane.frustumCulled=false
 scene.add(plane)
 let frame
 function apply(c,t){
  if(!c?.enabled)return
  renderer.getDrawingBufferSize(size)
  if(!frame||frame.image.width!==size.x||frame.image.height!==size.y){
   frame?.dispose()
   frame=uniforms.frame.value=new FramebufferTexture(size.x,size.y)
   frame.magFilter=frame.minFilter=LinearFilter
  }
  renderer.copyFramebufferToTexture(frame)
  uniforms.tint.value.fromArray(({amber:[1.075,1,.91],blue:[.91,.99,1.08],silver:[.97,.99,1.02]})[c.grade]??[1,1,1])
  uniforms.mono.value=c.grade==='silver'?.84:0
  uniforms.clock.value=Math.floor(t*24)
  uniforms.grain.value=c.grain
  uniforms.bend.value=c.distortion*.36
  uniforms.vig.value=c.vignette
  renderer.render(scene,camera)
 }
 return {apply,dispose(){frame?.dispose();plane.geometry.dispose();m.dispose()}}
}
