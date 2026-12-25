import {Color,DoubleSide,Float32BufferAttribute} from 'three'
import {scanKind} from './scanLibrary.js'

// Attach an explicit root-to-tip flexibility value for the wind pass.
function plant(surface,points,base,tip,weights){
 const n=surface.points.length/3
 if(points.length===3)surface.triangle(...points,base,tip)
 else surface.quad(...points,base,tip)
 for(let i=n;i<n+points.length;i++)surface.flex.push(0,weights[i-n])
}
function finishPlant(s,root,role){
 if(!s.indices.length)return
 s.finish(root,role)
 root.children.at(-1).geometry.setAttribute('uv',new Float32BufferAttribute(s.flex,2))
}

export function conifer(leaves,wood,rand,tone,x,y,z,h,r,color,bark){
 const peak=[x,y+h,z]
 const tiers=10
 for(let k=0;k<tiers;k++){
  const u=k/tiers,w=r*(1-u*.84)*(.83+rand()*.23),base=y+h*(.18+u*.8)
  const branches=8-k%3
  for(let j=0;j<branches;j++){
   const a=2*Math.PI*(j+rand()*.44)/branches+k*2.41
   const c=Math.cos(a),s=Math.sin(a),L=w*(.76+rand()*.3)
   const at=(f,d,v)=>[x+L*(c*f-s*d),base+v*L,z+L*(s*f+c*d)]
   const center=at(0,0,.16)
   wood.triangle(at(0,-.04,.16),at(0,.04,.16),at(.94,0,-.04),bark)
   const dark=tone(color,.28+.25*u+.11*rand()),tip=tone(color,.7+.5*u+.2*rand())
   for(let lobes=0;lobes<4;lobes++){
    const p=lobes/4,b=.46+rand()*.17
    for(const side of [-1,1]){
     const spread=side*(.32-.19*p)*(.72+rand()*.44)
     plant(leaves,[lobes?at(p,0,.18-p*.27):center,at(p+.28,0,.12-p*.24),
      at(Math.min(1.12,p+b*.56),spread,-.21*rand()-.07*p)],dark,tip,[p*.37,p*.48,.38+.58*p])
    }
   }
   if(k===tiers-1)plant(leaves,[at(0,0,0),at(.93,0,.03),peak],dark,tip,[0,.7,.65])
  }
 }
}

export function understory(root,p,height,Surface,rand,tone,paint){
 const fern=new Surface('Fern leaves',{side:DoubleSide,roughness:.61})
 const grass=new Surface('Forest grasses',{side:DoubleSide})
 const litter=new Surface('Leaf litter',{side:DoubleSide})
 const green=paint(p,'groundColor'),hue=paint(p,'treeColor')
 const straw=new Color('#b68c4e'),rust=new Color('#9f5326')
 fern.flex=[];grass.flex=[]
 const n=Math.min(2800,Math.round(p.width*p.depth*4.8))
 for(let j=0;j<n;j++){
  const x=(rand()-.5)*(p.width-.46),z=(rand()-.5)*(p.depth-.46)
  // Keep the centre walkable, with a meandering, tapering path.
  const edge=Math.abs(x-.53*Math.sin(z*.72))-(.72+.22*Math.sin(z*1.45))
  const y=height(x,z)+.003
  if(j%3===0){
   const leaf=rand()>.5?straw:rust,a=rand()*6.28,r=.035+rand()*.07
   const at=(u,v)=>[x+r*(u*Math.cos(a)-v*Math.sin(a)),y+r*(.04+.12*Math.abs(u)),z+r*(u*Math.sin(a)+v*Math.cos(a))]
   litter.quad(at(-1,0),at(-.2,.45),at(1,0),at(-.2,-.42),tone(leaf,.52),tone(leaf,.99))
  }
  if(edge<0||rand()<.18+.15*Math.sin(x*2+z*3))continue
  const q=Math.min(1,edge+.28)*(.12+.24*rand())
  for(let k=0;k<8;k++){
   const a=k*2.4+rand(),h=q*(.48+rand()*.56),b=.13+.55*rand()
   const px=x+.42*q*Math.cos(a),pz=z+.42*q*Math.sin(a),py=height(px,pz)-.014
   const blade=(u,d)=>[px+h*(Math.cos(a)*u*u*b+Math.sin(a)*d),py+h*u,pz+h*(Math.sin(a)*u*u*b-Math.cos(a)*d)]
   const dark=tone(green,.18+.22*rand()),tip=tone(green,.77+.7*rand())
   plant(grass,[blade(0,-.046),blade(0,.046),blade(.62,.035),blade(.62,-.035)],dark,tip,[0,0,.24,.24])
   plant(grass,[blade(.62,-.035),blade(.62,.035),blade(1,0)],tip,tip,[.24,.24,.56])
  }
  if(rand()>.042||edge<.5)continue
  const radius=.25+rand()*.41
  for(let k=0;k<9;k++){
   const a=k*2.4,L=(.65+rand()*.47)*radius
   const at=(t,d)=>[x+L*(Math.cos(a)*t-Math.sin(a)*d),y+L*(1.7*t-1.22*t*t)-.02,z+L*(Math.sin(a)*t+Math.cos(a)*d)]
   const light=tone(hue,1.17+.8*rand())
   for(let b=0;b<9;b++){
    const f=b/9
    plant(fern,[at(f,.009),at(f,-.009),at(f+.12,-.008),at(f+.12,.008)],hue,light,[f*.6,f*.6,(f+.12)*.6,(f+.12)*.6])
    if(b)for(const side of [-1,1]){
     const w=side*(.13-.075*f)
     plant(fern,[at(f,0),at(f+.082,0),at(f+.17,w),at(f+.06,w*.85)],hue,light,[f*.6,f*.6,f*.6+.04,f*.6+.04])
    }
   }
  }
 }
 finishPlant(fern,root,'Grass')
 finishPlant(grass,root,'Grass')
 litter.finish(root,'Grass')
}
export function dressRoom(root,p,Surface,paint,tone){
 const beams=new Surface('Oak beams',{roughness:.52})
 const metal=new Surface('Iron brackets',{roughness:.34,metalness:.7})
 const w=p.width/2,d=p.depth/2,h=p.height,m=Math.max(2,Math.round(p.depth/1.12))
 const stain=tone(paint(p,'floorColor'),.7),iron=new Color('#675447')
 for(let i=0;i<=m;i++){
  const z=(d-.16)*(i*2/m-1)
  beams.box(-w,w,h-.18,h,z-.075,z+.075,stain)
  for(const x of [-w+.22,w-.22]){
   metal.box(x-.048,x+.048,h-.186,h+.003,z-.079,z+.079,iron)
   for(const offset of [-.035,.035])metal.box(x+offset-.011,x+offset+.011,h-.202,h-.185,z-.01,z+.01,iron)
  }
 }
 beams.finish(root,'Walls')
 metal.finish(root,'Walls')
}
// Apply a tint on top of the scan in linear light. Keep the result in
// glTF's legal range both on export and after editing a preview colour.
export function scanTint(attribute){
 const gain=attribute.scanGain
 if(!gain)return
 const {array}=attribute
 for(let i=0;i<array.length;i++)array[i]=Math.min(1,array[i]*gain[i%3])
}
export function scanUVs(root){
 root.traverse(mesh=>{
  if(!mesh.isMesh||!scanKind(mesh.name))return
  const {position,normal,color}=mesh.geometry.attributes
  color.scanGain=mesh.name==='Meadow'?[3.5,2.8,3.95]:[2.35,2.5,2.9]
  scanTint(color)
  const uv=new Float32Array(position.count*2)
  for(let i=0;i<position.count;i++){
   const x=position.getX(i),z=position.getZ(i),y=position.getY(i)
   const scale=mesh.name==='Meadow'?2.1:1.5
   const top=Math.abs(normal.getY(i))>.58
   uv[i*2]=(top||Math.abs(normal.getZ(i))>.5?x:z)/scale
   uv[i*2+1]=(top?z:-y)/scale
  }
  mesh.geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
 })
}
export {finishPlant}
