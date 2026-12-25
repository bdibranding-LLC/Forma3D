import {Camera,DepthTexture,HalfFloatType,Mesh,LinearFilter,PlaneGeometry,Scene,ShaderMaterial,Vector2,Vector4,WebGLRenderTarget} from 'three'

// Match lensSample's pupil diameter in millimetres. A perspective depth
// buffer is affine in reciprocal distance, so the shader can work in pixels.
export function focusLens(camera,pose,height,lens){
 const scale=height*camera.projectionMatrix.elements[5]*.00025*pose.aperture
 return lens.set(1/camera.near,1/camera.far,1/Math.max(.01,pose.focus),scale)
}

// Preview only. One scene render, then gather a disk of defocused samples
// before the display transform. Movie frames use the physical lens sampler.
export function scanFocus(renderer){
 if(!renderer.extensions.has('EXT_color_buffer_float')&&!renderer.extensions.has('EXT_color_buffer_half_float'))
  return {render:(_camera,_pose,draw)=>draw(),dispose(){}}
 const size=new Vector2(),scene=new Scene(),screen=new Camera()
 const uniforms={colorMap:{value:null},depthMap:{value:null},pixel:{value:new Vector2()},lens:{value:new Vector4()}}
 const material=new ShaderMaterial({uniforms,depthTest:false,depthWrite:false,
  vertexShader:`
   varying vec2 st;
   void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`
   varying vec2 st;
   uniform highp sampler2D colorMap,depthMap;
   uniform vec2 pixel;
   uniform vec4 lens;
   float coc(vec2 uv){
    float z=texture2D(depthMap,uv).r;
    return ((1.-z)*lens.x+z*lens.y-lens.z)*lens.w;
   }
   void main(){
    vec4 center=texture2D(colorMap,st);
    float blur=coc(st),radius=min(abs(blur),18.);
    // Resolve high-frequency hair highlights with a small tent filter.
    // Never mix the distant canopy into the focused subject's silhouette.
    if(radius<1.5){
     vec4 sum=center*1.6;
     float norm=1.6;
     for(int j=0;j<4;j++){
      vec2 tap=st+pixel*vec2(j<2?-.68:.68,j==0||j==2?-.68:.68);
      float matchDepth=1.-smoothstep(.6,1.5,abs(coc(tap)-blur));
      sum+=texture2D(colorMap,tap)*matchDepth;
      norm+=matchDepth;
     }
     center=mix(center,sum/norm,1.-smoothstep(.08,.46,dot(center.rgb,vec3(.2126,.7152,.0722))));
    }
    gl_FragColor=center;
    if(radius>.65){
     // Rotate a sunflower disk per pixel to break up repeated highlights.
     float angle=6.2831853*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
     vec2 axis=vec2(cos(angle),sin(angle));
     mat2 stepAngle=mat2(-.737369,.67549,-.67549,-.737369);
     vec4 total=center;
     float count=1.;
     for(int i=0;i<24;i++){
      float span=radius*sqrt((float(i)+.5)/24.);
      vec2 tap=st+axis*pixel*span;
      axis=stepAngle*axis;
      // A sample has to be on this side of focus and its own blur disk
      // must reach the destination. Keep the eyes and silhouette intact.
      float support=sign(blur)*coc(tap);
      float weight=smoothstep(max(.5,span-.75),span+.75,support);
      total+=weight*texture2D(colorMap,tap);
      count+=weight;
     }
     gl_FragColor=mix(center,total/count,smoothstep(.65,1.5,radius));
    }
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`})
 const quad=new Mesh(new PlaneGeometry(2,2),material)
 quad.frustumCulled=false
 scene.add(quad)
 let target
 function render(camera,pose,draw){
  renderer.getDrawingBufferSize(size)
  if(!size.x||!size.y||renderer.getRenderTarget())return draw()
  const scale=size.x*size.y<=540000&&Math.max(size.x,size.y)*2<=renderer.capabilities.maxTextureSize?2:1
  if(!target||target.width!==size.x*scale||target.height!==size.y*scale){
   target?.dispose()
   // A single subpixel strand can cover a pixel on one frame and vanish on
   // the next. Resolve hardware coverage before gathering the blur disk.
   target=new WebGLRenderTarget(size.x*scale,size.y*scale,{type:HalfFloatType,samples:Math.min(4,renderer.capabilities.maxSamples),
    magFilter:LinearFilter,minFilter:LinearFilter,
    depthTexture:new DepthTexture(size.x*scale,size.y*scale)})
   uniforms.colorMap.value=target.texture
   uniforms.depthMap.value=target.depthTexture
  }
  uniforms.pixel.value.set(1/size.x,1/size.y)
  focusLens(camera,pose,size.y,uniforms.lens.value)
  renderer.setRenderTarget(target)
  try{draw()}finally{renderer.setRenderTarget(null)}
  renderer.render(scene,screen)
 }
 return {render,dispose(){target?.dispose();quad.geometry.dispose();material.dispose()}}
}
