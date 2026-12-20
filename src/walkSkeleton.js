import {Vector3} from 'three'

// Brandon v48's baked GLB stores 31 independent deform transforms. glTF
// preserves the joint origin, rotation and stretch but omits bone lengths.
// Rest lengths in metres from BodyRig's Edit bones. Local +Y is head to tail.
const lengths={
 spine:.184164,'spine.001':.070990,'spine.002':.063429,'spine.003':.140668,
 'spine.004':.212987,'spine.005':.066819,'spine.006':.160212,
 shoulder:.167089,upper_arm:.128854,forearm:.131513,hand:.110634,
 thigh:.214311,shin:.226494,foot:.145384,toe:.084052
}
const colors={L:'#4ce6ef',R:'#ff897b',center:'#ffce59'}

export function skeletonSegments(root){
 const segments=[]
 function add(bone,side,length,child){
  segments.push({bone,side,length,child,name:bone.userData.name||bone.name,
   a:new Vector3(),b:new Vector3()})
 }
 root.traverse(bone=>{
  if(!bone.isBone)return
  const name=bone.userData.name||bone.name
  if(name.startsWith('DEF-')){
   const [,part,side]=/^DEF-(.+?)\.([LR])(?:\.001)?$/.exec(name)||[]
   const length=lengths[part||name.slice(4)]
   if(length)add(bone,side||'center',length)
  }else{
   // The local 22-joint rig has a true hierarchy, with identity bind axes.
   // Connect its actual pivots, omitting the non-deforming ground root.
   if(name==='Root')return
   for(const child of bone.children){
    if(child.isBone)add(bone,child.name.startsWith('Left')?'L':child.name.startsWith('Right')?'R':'center',0,child)
   }
  }
 })
 return segments
}

export function projectRig(segments,camera,width,height){
 for(const item of segments){
  const {a,b,bone,length,child}=item
  a.setFromMatrixPosition(bone.matrixWorld)
  if(child)b.setFromMatrixPosition(child.matrixWorld)
  else b.set(0,length,0).applyMatrix4(bone.matrixWorld)
  for(const p of [a,b]){
   p.project(camera)
   p.x=(p.x+1)*width/2
   p.y=(1-p.y)*height/2
  }
 }
 // Near-side bones are painted last when the arms overlap in profile.
 return segments.sort((x,y)=>(y.a.z+y.b.z)-(x.a.z+x.b.z))
}

export function drawRig(ctx,segments,camera,w,h,{side='both',scale=1}={}){
 const radius=Math.max(2.4,Math.min(6,h*.0065*scale))
 ctx.save()
 ctx.lineJoin='round'
 ctx.lineCap='round'
 for(const item of projectRig(segments,camera,w,h)){
  if(side!=='both'&&item.side!=='center'&&side!==item.side)continue
  const {a,b}=item
  if(a.z< -1||a.z>1||b.z< -1||b.z>1)continue
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)
  const thickness=Math.min(len*.16,radius*1.45)
  const x=a.x+dx*.30,y=a.y+dy*.30
  const ox=-dy*thickness/(len||1),oy=dx*thickness/(len||1)
  ctx.strokeStyle='#10202d'
  ctx.lineWidth=Math.max(1.2,radius*.41)
  ctx.fillStyle=colors[item.side]
  ctx.beginPath()
  ctx.moveTo(a.x,a.y);ctx.lineTo(x+ox,y+oy);ctx.lineTo(b.x,b.y);ctx.lineTo(x-ox,y-oy)
  ctx.closePath();ctx.stroke();ctx.fill()
  ctx.fillStyle='#ffffff70'
  ctx.beginPath()
  ctx.moveTo(a.x,a.y);ctx.lineTo(x+ox,y+oy);ctx.lineTo(b.x,b.y);ctx.fill()
  for(const point of [a,b]){
   ctx.beginPath()
   ctx.arc(point.x,point.y,radius,0,Math.PI*2)
   ctx.fillStyle=colors[item.side]
   ctx.fill();ctx.stroke()
  }
 }
 ctx.restore()
}

export function rigOverlay(root,container){
 const canvas=document.createElement('canvas')
 const ctx=canvas.getContext('2d')
 canvas.setAttribute('aria-hidden','true')
 Object.assign(canvas.style,{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'})
 container.append(canvas)
 const segments=skeletonSegments(root)
 return {
  paint(camera,upper){
   const w=container.clientWidth,h=container.clientHeight,dpr=Math.min(2,devicePixelRatio||1)
   if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
   }
   ctx.setTransform(dpr,0,0,dpr,0,0)
   ctx.clearRect(0,0,w,h)
   drawRig(ctx,segments,camera,w,h,{scale:upper?1.28:1})
  },
  dispose(){canvas.remove()}
 }
}
