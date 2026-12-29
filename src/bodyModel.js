import * as T from 'three'
import {bodyDefaults,bodyChoices,filmRecord} from './bodyOptions.js'
import {noseRecord,complexionRecord,featureRecord} from './portraitOptions.js'
import {noseSculpt} from './noseSculpt.js'
import {shapeNose} from './noseMesh.js'
import {styleBodyHair} from './bodyHair.js'
import {portraitBrowColor,portraitFeatures,portraitRelief,portraitSkin,portraitTraits,filmTraits,jawCenter,lipTilt} from './portraitFace.js'
import {bindSkinDiffusion} from './portraitDiffusion.js'
import {likenessRecord} from './likeness.js'
import {designRecord,layerChoices} from './garmentOptions.js'

// Measurements in millimetres, exported in metres. The subject faces +Z.
const {sin,cos,sqrt,exp,abs,max,min,PI}=Math
const clamp=(n,a,b)=>max(a,min(n,b))
const mix=(a,b,t)=>a+(b-a)*t
const ease=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const bump=(d,width)=>exp(-((d/width)**2))
const series=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n))
const vector=p=>new T.Vector3(...p)
const tau=2*PI
const shade=(color,amount)=>new T.Color(color).multiplyScalar(amount)

export function checkColor(c){
 if(typeof c!=='string'||!/^#[\da-f]{6}$/i.test(c))throw Error('Choose a six-digit color.')
}

function shirtColors(shirt){
 checkColor(shirt)
 return {Jersey:shirt,'Ribbed edges':shade(shirt,.54),'Raglan panels':shade(shirt,.78)}
}

function pantsColors(pants){
 checkColor(pants)
 return {
  'Track pants':pants,Seams:pants===bodyDefaults.pants?'#1c2531':shade(pants,.52),
  'Knee panels':pants===bodyDefaults.pants?'#303b4b':new T.Color(pants).lerp(new T.Color('#ffffff'),.04)
 }
}

function skinColors(value,portrait,undertone=0){
 const skin=new T.Color(value)
 // Shift the linear base for the entire body, including the lips and ear
 // folds. Preserve the chosen swatch so neutral always restores it.
 if(portrait&&undertone){
  skin.r=min(1,skin.r*(1+.032*undertone))
  skin.g=min(1,skin.g*(1+.113*undertone))
  skin.b=min(1,skin.b*(1-.296*undertone))
 }
 return {
  Skin:new T.Color(skin),'Ear relief':shade(skin,.67),Creases:shade(skin,.17),
  Lips:portrait?new T.Color(skin):new T.Color(skin).multiply(new T.Color(1,.58,.68)),
  Nails:new T.Color(skin).lerp(new T.Color('#e7b8a2'),.3)
 }
}

function paint(model,rig,colors){
 for(const root of [model,rig])root?.traverse(o=>{
  if(!o.isMesh)return
  for(const m of Array.isArray(o.material)?o.material:[o.material]){
   if(Object.hasOwn(colors,m.name)){
    if(m.userData.formaLipBase)m.userData.formaLipBase=colors.Lips.toArray()
    else m.color.set(colors[m.name])
   }
  }
 })
}

export function updateBodyTones(model,rig,previous,next){
 const portrait=next.detail==='portrait'
 const retint=previous.skin!==next.skin||previous.complexion?.undertone!==next.complexion?.undertone
 const colors=retint?skinColors(next.skin,portrait,next.complexion?.undertone):{}
 if(previous.hairColor!==next.hairColor){
  colors[bodyChoices.hair[next.hair][0]]=next.hairColor
  if(portrait&&next.film)colors.Beard=next.hairColor
  if(portrait)colors.Brows=portraitBrowColor(next.hairColor)
 }
 paint(model,rig,colors)
 return colors.Skin
}

// Posed previews use cloned materials. Recolor both copies so switching
// expressions and saving the neutral body always use the same palette.
export function updateOutfitColors(model,rig,previous,next){
 if(!previous||Object.keys({...previous,...next}).some(key=>
  key!=='shirt'&&key!=='pants'&&previous[key]!==next[key]))return false
 if(previous.shirt===next.shirt&&previous.pants===next.pants)return true
 const {shirt,pants}={...bodyDefaults,...next}
 const colors={
  ...previous.shirt!==next.shirt&&shirtColors(shirt),
  ...previous.pants!==next.pants&&pantsColors(pants)
 }
 paint(model,rig,colors)
 return true
}

export function bodyTriangles(model){
 let count=0
 model.traverseVisible(mesh=>{
  if(mesh.isMesh)count+=(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3
 })
 return count
}

// Shape-preserving cubic interpolation through measured cross sections.
function profile(rows){
 const last=rows.length-1
 const slopes=rows.map((row,i)=>row.map((v,k)=>{
  const a=rows[i-1],b=rows[i+1]
  const l=a?(v-a[k])/(row[0]-a[0]):0, r=b?(b[k]-v)/(b[0]-row[0]):0
  return i===0?r:i===last?l:l*r<=0?0:2*l*r/(l+r)
 }))
 // Surfaces sample a whole ring at one height, so keep the last section.
 let at,section
 return y=>{
  if(y===at)return section
  let i=0
  while(i<last-1&&rows[i+1][0]<y)i++
  const a=rows[i],b=rows[i+1],h=b[0]-a[0],t=clamp((y-a[0])/h,0,1),s=1-t
  at=y
  return section=a.map((v,k)=>mix(v,b[k],t*t*(3-2*t))+h*t*s*(s*slopes[i][k]-t*slopes[i+1][k]))
 }
}

// Area-weighted vertex normals for an indexed surface, written in place.
function smoothNormals(pos,idx,count){
 const n=new Float32Array(count*3)
 for(let k=0;k<idx.length;k+=3){
  const a=idx[k]*3,b=idx[k+1]*3,c=idx[k+2]*3
  const px=pos[c]-pos[b],py=pos[c+1]-pos[b+1],pz=pos[c+2]-pos[b+2]
  const qx=pos[a]-pos[b],qy=pos[a+1]-pos[b+1],qz=pos[a+2]-pos[b+2]
  const x=py*qz-pz*qy,y=pz*qx-px*qz,z=px*qy-py*qx
  n[a]+=x;n[a+1]+=y;n[a+2]+=z
  n[b]+=x;n[b+1]+=y;n[b+2]+=z
  n[c]+=x;n[c+1]+=y;n[c+2]+=z
 }
 for(let k=0;k<n.length;k+=3){
  const x=n[k],y=n[k+1],z=n[k+2],f=1/(Math.sqrt(x*x+y*y+z*z)||1)
  n[k]=x*f;n[k+1]=y*f;n[k+2]=z*f
 }
 return n
}

export function checkBodyMeasurements({height,build,shoulders}){
 for(const [v,lo,hi] of [[height,1.5,2.1],[build,.8,1.2],[shoulders,.8,1.2]])
  if(!Number.isFinite(v)||v<lo||v>hi)throw Error('Check body measurements.')
}

// The editor can retain its existing head and lower body for proportion
// edits. Track the generator's ranges privately, never as exported metadata.
const regions=new WeakMap()
export function bodyModel(options={},previous){
 const settings={...bodyDefaults,...options}
 const {height,build,shoulders,shirt,skin,hairColor,eyes,pants,head:shape,hair:cut,outfit}=settings
 checkBodyMeasurements(settings)
 for(const c of [skin,hairColor,eyes])checkColor(c)
 const colors={...shirtColors(shirt),...pantsColors(pants)}
 for(const [key,choices] of Object.entries(bodyChoices))
  if(typeof settings[key]!=='string'||!Object.hasOwn(choices,settings[key]))throw Error('Choose a listed body style.')
 const game=settings.detail==='game'
 const portrait=settings.detail==='portrait'
 const film=portrait&&settings.film!=null?filmRecord(settings.film):null
 const source=portraitTraits[shape]
 const traits=portrait?(film?filmTraits(source,film):{...source}):null
 const likeness=portrait&&settings.likeness?likenessRecord(settings.likeness):null
 if(portrait&&settings.features!=null)traits.features=featureRecord(settings.features)
 if(portrait&&settings.nose!=null)traits.nasal=noseSculpt(traits,noseRecord(settings.nose),likeness)
 if(portrait&&settings.complexion!=null)traits.complexion=complexionRecord(settings.complexion)
 const design=settings.design?designRecord(settings.design,true):null
 const root=new T.Group()
 root.name='Studio athlete'
 const scale=height/1780
 const saved=regions.get(previous)
 const keepLower=saved&&saved.build===build
 const bounds={build},fresh=[]
 function retain(start,end){
  for(let i=start;i<end;i++)root.add(previous.children[i].clone(false))
 }
 // A shared skin or fabric must remain one material for rig batching.
 const materials=saved&&new Map(previous.children.map(mesh=>[mesh.material.name,mesh.material]))
 const finish=(name,color,roughness=.78)=>materials?.get(name)??new T.MeshStandardMaterial({name,color,roughness,metalness:0})
 const cloth=name=>finish(name,colors[name])
 const palette=skinColors(skin,portrait,traits?.complexion?.undertone)
 const tone=finish('Skin',palette.Skin,.62),earShade=finish('Ear relief',palette['Ear relief'])
 const lip=finish('Lips',palette.Lips,.53)
 const shadow=finish('Creases',palette.Creases),brow=finish('Brows','#302320')
 const hair=finish(bodyChoices.hair[cut][0],hairColor,.9),iris=finish('Iris',eyes,.75)
 const beard=film&&film.beard!=='none'?finish('Beard',hairColor,.59):null
 const lash=finish('Pupil','#120f12',.73),white=finish('Sclera','#d4c3af',.59)
 const nails=finish('Nails',palette.Nails,.44)
 const fabric=cloth('Jersey'),rib=cloth('Ribbed edges')
 const inset=cloth('Raglan panels'),trim=finish('Reflective tape','#b7d8cd',.41)
 if(design)for(const m of [fabric,rib,inset]){
  m.roughness=design.roughness
  m.userData.clothFabric=design.fabric
 }
 const bottoms=cloth('Track pants'),binding=cloth('Seams'),panel=cloth('Knee panels')
 const sole=finish('Shoe rubber','#dfded3')
 const sneaker=finish('Knit sneakers','#384553'),lace=finish('Laces','#e7e5db')
 const arms=1+(build-1)*.78,waist=1+(build-1)*.93,legs=1+(build-1)*.7
 const span=1+(shoulders-1)*.85+(build-1)*.22
 function mesh(name,g,mat){
  // A uniform scale leaves the normals as they are.
  const p=g.attributes.position.array
  for(let i=0;i<p.length;i++)p[i]*=scale
  const obj=new T.Mesh(g,mat)
  obj.name=name
  if(mat.userData.clothFabric)obj.userData.clothFabric=mat.userData.clothFabric
  obj.castShadow=obj.receiveShadow=true
  root.add(obj)
  fresh.push(obj)
  return obj
 }
 // Sample the same parametric surfaces at two resolutions before rigging.
 // Closed rings retain the four cardinal directions. Open sheets retain
 // both edges, including the mirrored inseam and the garment trim.
 function sheet(name,mat,n,m,fn,{ring=false,flip=false,caps=false,gameCols,gameRows}={}){
  if(game){
   n=gameCols??(ring?max(8,4*Math.round(n/8)):max(2,Math.round(n/2)))
   m=gameRows??max(2,Math.floor(m/2))
  }
  const stride=ring?n:n+1,body=stride*(m+1),count=body+(caps?2:0)
  const pos=new Float32Array(count*3),idx=new (count>65535?Uint32Array:Uint16Array)(6*n*m+(caps?6*n:0))
  let p=0,q=0
  const tri=(a,b,c)=>{idx[q++]=a;idx[q++]=flip?c:b;idx[q++]=flip?b:c}
  for(let j=0;j<=m;j++){
   for(let i=0;i<stride;i++){
    const v=fn(i/n,j/m)
    pos[p++]=v[0];pos[p++]=v[1];pos[p++]=v[2]
   }
   if(!j)continue
   for(let i=0;i<n;i++){
    const a=(j-1)*stride+i,b=(j-1)*stride+(i+1)%stride
    tri(a,b,b+stride);tri(a,b+stride,a+stride)
   }
  }
  if(caps)for(const edge of [0,m]){
   const c=p/3,from=3*edge*stride
   let x=0,y=0,z=0
   for(let i=0;i<n;i++){x+=pos[from+3*i];y+=pos[from+3*i+1];z+=pos[from+3*i+2]}
   pos[p++]=x/n;pos[p++]=y/n;pos[p++]=z/n
   for(let i=0;i<n;i++){
    const a=edge*stride+i,b=edge*stride+(i+1)%n
    if(edge)tri(c,a,b);else tri(c,b,a)
   }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(pos,3));g.setIndex(new T.BufferAttribute(idx,1))
  g.setAttribute('normal',new T.BufferAttribute(smoothNormals(pos,idx,count),3))
  return mesh(name,g,mat)
 }
 function loft(name,mat,rows,shape=(x,y,z)=>[x,y,z],n=40,steps=4,flip=false){
  const read=profile(rows)
  // Each row gives height, half width, front, back and optional lateral offset.
  const point=(a,y)=>{
   const [,w,f,b,x=0]=read(y)
   return shape(x+w*sin(a),y,(f+b+(f-b)*cos(a))/2,a)
  }
  // Retain a ring at every measured section, especially fingers and joints.
  const m=(rows.length-1)*steps,gameRows=(rows.length-1)*max(1,Math.floor(steps/2))
  sheet(name,mat,n,m,(u,v)=>{
   const k=v*(rows.length-1),i=min(rows.length-2,Math.floor(k))
   return point(tau*u,mix(rows[i][0],rows[i+1][0],k-i))
  },{ring:true,flip,caps:true,gameRows})
  return point
 }
 function cord(name,mat,points,r,closed=false){
  const curve=new T.CatmullRomCurve3(points.map(vector),closed)
  const segments=game?max(5,Math.ceil(points.length*.6)):points.length*2
  mesh(name,new T.TubeGeometry(curve,segments,r,game?4:7,closed),mat)
 }
 function oval(name,mat,x,y,z,w,h,d,angle=0){
  const g=new T.SphereGeometry(1,game?12:24,game?8:16)
  g.scale(w,h,d);g.rotateZ(angle);g.translate(x,y,z)
  mesh(name,g,mat)
 }

 // Head, jaw, neck and landmarks. The cheek and lips follow the same surface
 // as the nasal bridge and orbital rims so profile views retain their depth.
 // Deform the shared cross sections before fitting lids, lips, ears and hair.
 // Keep the eye and mouth coordinates used by the motion rig in place.
 // Portrait half-widths in mm. Shape the chin, gonial angle and cheek
 // independently so a broad jaw still turns inward below the cheekbone.
 const mandibles={
  oval:{1547:8,1551:23,1565:44.5,1584:58.5,1607:66,1628:71.6},
  square:{1547:10,1551:25,1565:48,1584:64,1607:70,1628:74.9},
  round:{1547:9,1551:24,1565:45.5,1584:61.5,1607:70.2,1628:77.1},
  tapered:{1547:6,1551:21,1565:39,1584:53.5,1607:62.4,1628:69.3}
 }
 const head=profile([
  [1547,8,82,65],[1551,23,92,35],[1565,44,98,-12],[1584,59,94,-36],
  [1607,67,96,-63],[1628,72,95,-81],[1645,76,92,-92],[1664,75,90,-99],
  [1682,75,94,-101],[1701,77,90,-99],[1719,77,84,-95],[1737,73,74,-86],
  [1754,61,57,-70],[1766,44,37,-50],[1772,26,18,-33],[1775,3,-5,-10]
 ].map(([y,w,f,b])=>{
  const jaw=bump(y-1581,31),cheek=bump(y-1622,36),temple=bump(y-1698,44)
  if(shape==='square'){w+=12*jaw+4*cheek+3*temple;f+=3*bump(y-1560,15)}
  if(shape==='round'){w+=5*jaw+10*cheek+5*temple;f+=4*cheek;b-=5*cheek}
  if(shape==='tapered'){w+=4*temple-9*jaw-3*cheek;f+=4*bump(y-1560,19)}
  if(portrait){
   if(shape==='round')w-=4.1*bump(y-1619,41)
   w=mandibles[shape][y]??w
   if(film){
    // Soften the jaw angle below the mouth and hollow the temple without
    // moving the eye-line or opening a gap above the fitted ear.
    w+=film.maturity*(1.4*bump(y-1578,19)-.85*bump(y-1686,17))
    w+=1.9*bump(y-1608,19)-1.7*bump(y-1643,16)-1.35*bump(y-1580,18)
    f-=2.2*bump(y-1562,17)+1.3*bump(y-1683,12)
   }
   if(likeness){
    w+=7*likeness.jaw*jaw+6*likeness.cheeks*bump(y-1635,30)+5*likeness.chinWidth*bump(y-1561,15)
    f+=8*likeness.chin*bump(y-1564,18)+6*likeness.forehead*bump(y-1707,28)
   }
   f+=2.1*bump(y-1593,19)-2.1*bump(y-1563,12)-1.8*bump(y-1659,13)
   b+=7.5*bump(y-1585,20)
   // Vary frontal slope and occipital depth above the brow. Taper the
   // offsets to zero at the crown shared by the scalp and groom.
   const vault=ease(1682,1722,y)*ease(1775,1740,y)
   f+=traits.forehead*vault
   b-=traits.occiput*vault
  }
  return [y,w,f,b]
 }))
 const facial=(x,y)=>{
  if(portrait)return portraitRelief(x,y,traits)+(likeness&&!traits.nasal?8*likeness.nose*bump(x,11)*bump(y-1627,18):0)
  const s=abs(x)
  const f=(cx,cy,w,h)=>bump(s-cx,w)*bump(y-cy,h)
  return 6*f(50,1642,23,19)-7*f(32,1661,20,13)+4*f(27,1679,25,9)
   +15*f(0,1647,10,32)+16*f(0,1626,13,12)+10*f(12,1619,7,6)
   +2*f(5,1606,3,10)-2*f(0,1610,3,8)+4*f(0,1595,27,9)-2*f(0,1577,19,4)
   -3*f(56,1601,13,19)+1.8*f(0,1566,19,10)
 }
 function face(x,y){
  const [,w,f,b]=head(y)
  const flatten=ease(1550,1600,y)*ease(1730,1680,y)
  const factor=mix(1,1.26,flatten)
  const center=portrait?jawCenter(y,traits):0
  const cosA=sqrt(max(0,1-((x-center)/w)**2))
  return (f+b+(f-b)*cosA**(1/factor))/2+facial(x,y)*ease(0,.55,cosA)
 }
 function skull(a,y){
  const [,w,f,b]=head(y),x=w*sin(a)+(portrait?jawCenter(y,traits):0)
  return [x,y+(cut==='bald'?5*ease(1700,1775,y):0),cos(a)>0?face(x,y):(f+b+(f-b)*cos(a))/2]
 }
 // Concentrate the game mesh around the nose, mouth and eye sockets.
 if(saved)retain(0,saved.neck)
 else{
  const surface=(u,v)=>{
   const a=tau*u
   if(portrait)return skull(a-.51*sin(a),1547+228*v-19*sin(PI*v))
   return skull(game?a-.42*sin(a):a,1547+228*v)
  }
  const sculpt=sheet('Head sculpt',tone,portrait?264:144,portrait?210:126,surface,
   {ring:true,caps:true,gameCols:84,gameRows:76})
  if(traits?.nasal)shapeNose(sculpt,surface,scale,traits.nasal)
 }
 bounds.neck=root.children.length
 if(keepLower)retain(saved.neck,saved.features)
 else loft('Neck',tone,[[1448,78,48,-58],[1490,62,43,-61],[1523,53,46,-69],[1553,52,46,-66],
  [1586,54,49,-64],[1620,55,46,-64]],(x,y,z,a)=>{
   if(portrait){
    const front=ease(-.4,.8,cos(a)),s=abs(sin(a)),rise=ease(1490,1600,y)
    const tendon=bump(s-.34-.57*rise,.125)*ease(-.25,.27,cos(a))
    const throat=(5*bump(x,11)*bump(y-1536,10)-2.3*bump(x,20)*bump(y-1550,8))*front
    const fold=film?film.maturity*front*(.6*bump(y-1519-.018*x*x,2)+.47*bump(y-1530-.013*x*x,1.7)):0
    return [x*(1+(build-1)*.44-.065*bump(y-1556,38)+.04*tendon),y,z+4*tendon+throat-5*rise-fold]
   }
   const tendon=bump(abs(sin(a))-.52-.0025*(y-1520),.13)*max(0,cos(a))
   return [x*(1+(build-1)*.44),y,z+tendon*3+4*bump(x,12)*bump(y-1533,8)]
  })
 bounds.features=root.children.length
 if(saved)retain(saved.features,saved.torso)
 else{
  styleBodyHair(cut,hair,{sheet,loft,skull,ease,mix,bump,mesh,portrait,film})
  const earShift=head(1645)[1]-76
  for(const side of [-1,1]){
   const tag=side===1?'Left ':'Right '
   if(portrait){
    portraitFeatures({side,tag,face,earShift,skin:tone,brow,white,iris,lash,eyes,hairColor,sheet,mesh,traits,beard,head})
    continue
   }
   const at=(x,y,d=0)=>[side*x,y,face(x,y)+d]
   oval(tag+'ear',tone,(76+earShift)*side,1642,-2,12,30,16,-side*.16)
   oval(tag+'ear concha',earShade,(79+earShift)*side,1645,7,8,20,8,-side*.15)
   cord(tag+'helix',tone,series(18,t=>{
    const a=-1.3+t*4.8
    return [(77+earShift+9*cos(a)+3*sin(a))*side,1644+25*sin(a),12-2*cos(a)]
   }),2.7)
   cord(tag+'antihelix',tone,[[78,1635,14],[81,1641,15],[80,1650,15],[76,1658,14]].map(([x,y,z])=>[(x+earShift)*side,y,z]),1.9)
   const eye=(u,v,d=0)=>{
    const x=17+30*u,arch=.018+.982*sin(u*PI)**.78
    const y=1658+2*u+(-4+v*9.6)*arch
    return at(x,y,.6+4.2*arch*(1-(v-.5)**2)+d)
   }
   sheet(tag+'eye',white,36,12,(u,v)=>eye(u,v),{flip:side<0})
   const eyeDisk=(mat,label,r,d)=>{
    sheet(tag+label,mat,36,8,(u,v)=>{
     const a=tau*u,t=r*(.015+.985*v)
     return eye(.49+t*sin(a)/30,.51+t*cos(a)/12,d)
    },{ring:true,flip:side<0})
   }
   eyeDisk(iris,'iris',5.9,.22)
   eyeDisk(lash,'pupil',3.2,.43)
   oval(tag+'catch light',white,...eye(.49-.060*side,.68,.58),.68,.68,.68)
   for(const upper of [0,1]){
    const rim=(u,v)=>{
     const [x,y,z]=eye(u,upper)
     const yy=y+(upper?6:-5)*v*(.06+.94*sin(u*PI)**.6)
     return [x,yy,mix(z+.4,face(x,yy)-.6,v)+1.25*sin(v*PI)]
    }
    // localEyes matches the moving crease on this 36-column grid.
    sheet(tag+(upper?'upper':'lower')+' eyelid',tone,36,8,rim,{flip:(upper?1:-1)!==side,gameCols:36})
   }
   cord(tag+'lash line',brow,series(25,u=>eye(u,1,.6)),.69)
   sheet(tag+'brow',brow,36,5,(u,v)=>{
    const x=12+44*u,y=1674+6*sin(u*2.6)-2*u+(v-.5)*(.35+6*(1-u**2)*ease(0,.13,u))
    return at(x,y,1+.28*sin(v*PI))
   },{flip:side<0})
   sheet(tag+'nostril',shadow,24,4,(u,v)=>{
    const a=tau*u,r=.03+.97*v
    return at(8.8+3.7*r*sin(a),1617+1.5*r*cos(a)+r*sin(a),.72)
   },{ring:true,flip:side<0})
  }
  const seam=x=>1592+1.9*(x/24)**2+.8*bump(x,4)+(portrait?lipTilt(x,traits):0)
  // Preserve all 18 lip vertices per column for the oral lining.
  // Portrait pigment is local to the vermilion. Its outermost rows fade
  // back to the same skin base as the face, including on dark palettes.
  for(const upper of [false,true]){
   sheet(upper?'Upper lip':'Lower lip',lip,60,8,(u,v)=>{
    const x=u*48-24,w=.02+.98*sin(PI*u)**.9
    const h=upper?5+1.9*bump(abs(x)-6,4)-1.4*bump(x,3):-7
    const y=seam(x)+v*h*w
    if(portrait){
     // Keep the shared contact line and upper peak used by the rig.
     // Soften the notch at the centre of the bow and broaden the two
     // lower cushions before they turn into the corners of the mouth.
     const a=abs(x),side=traits.cheek*Math.sign(x)*ease(0,8,a)
     const outer=upper?.72*ease(4,0,a)+(.85+.18*side)*ease(8,14,a)*ease(24,15,a)
      :-(1.38-.29*side)*bump(a-11,7)*ease(24,17,a)+.22*side*w
     // Extend the skin-coloured edge past each corner. The head surface
     // recedes behind the mouth when the jaw opens, so a taper to zero
     // here would reveal a second, dark slit above the contact line.
     const corner=ease(14,20,a)*(1-.36*ease(22,24,a))
     const cushion=film?(upper?1.66:-1.92)*(1-.66*film.maturity)*v*w:0
     // Preserve all 61 shared contact points, including the oral lining.
     // The editable height fans away from the seam and tapers at the corners.
     const f=traits.features
     const bow=f?.bow??0
     const lift=upper?(.54+2.36*(f?.upper??0))+bow*(1.08*bump(a-6.4,3.8)-.91*bump(x,3))
      :-.62-2.84*(f?.lower??0)
     const rim=y+cushion+outer*v+(upper?2.45:-2.12)*corner*v**3+(f?lift*v*w:0)
     const pad=upper?1.43+.68*bump(x-.52*traits.nose,5.5)+(.45+.17*side)*bump(a-10,4)
      :1.79+(.67-.24*side)*bump(a-6,6)
     // Broad rolls turn tangent to the skin at the edge. Fine vertical
     // furrows fan out from the seam and disappear before that transition.
     const fan=x*(1+.055*v)+.17*sin(x*.87+v)
     const crease=.075*bump(sin(fan*1.21+sin(x*.45)),.36)+.04*bump(sin(fan*1.78+.7),.41)
     const lipAge=film?.maturity??0
     const fullness=f?.volume??0
     const body=f?pad*(1+.24*fullness+.16*(upper?f.upper:f.lower))+.24*bump(a-6.5,7.2):pad
     const roll=sin(v*PI)**(f?1.63:1.78)*(body*(1-.19*lipAge)-crease*(1+1.6*lipAge))
     const depth=.16+w*(.97*ease(.92,.16,v)+roll)-.24*ease(.46,1,v)-.12*ease(18,24,a)*v
     return [x,rim,face(x,rim)+depth]
    }
    return [x,y,face(x,y)+.38+w*(1-v+1.8*sin(v*PI))]
   },{flip:!upper,gameCols:60,gameRows:8})
  }
  cord('Mouth',shadow,series(42,t=>{
   const x=t*48-24,y=seam(x)
   const depth=portrait?.17+.97*sin(PI*t)**.9:.55+sin(PI*t)**.9
   return [x,y,face(x,y)+depth]
  }),portrait?.115:.57)
 }

 bounds.torso=root.children.length
 const offset=(point,a,y,d)=>{const [x,h,z]=point(a,y);return [x+d*sin(a),h,z+d*cos(a)]}
 const jacket=outfit==='jacket',crew=outfit==='crew',vest=outfit==='utility',long=crew||jacket
 const top={tee:'Performance tee',jacket:'Track jacket',crew:'Sweatshirt',utility:'Utility vest'}
 const tee=loft(top[outfit],fabric,[
  [944,166,114,-120],[952,166,115,-120],[969,162,114,-119],[984,164,116,-122],
  [1010,157,111,-116],[1050,153,109,-112],[1105,150,113,-110],[1170,155,108,-111],
  [1230,170,112,-117],[1290,183,125,-120],[1335,192,132,-119],[1385,196,115,-110],
  [1425,210,95,-98],[1452,207,79,-88],[1470,176,69,-83],[1484,130,59,-79],
  [1501,82,62,-85],[1509,58,40,-69]
 ],(x,y,z,a)=>{
  const ax=abs(x),f=max(0,cos(a)),b=max(0,-cos(a))
  const hem=ease(1050,975,y)
  const width=mix(mix(waist,legs,hem),span,ease(1170,1450,y))
  const chest=7*bump(ax-85,56)*bump(y-1341,45)-3*bump(x,12)*bump(y-1320,90)
  const drape=(2.6*sin((y-920)*.105+3*sin(a))+1.3*sin(4*a-y*.08))*bump(y-1007,64)
  const folds=3*(sin(9*a+y*.009)+.64*cos(14*a-y*.014))*bump(y-1110,151)
  const easeFit=crew?15*ease(973,1010,y):vest?10:jacket?7:0
  const contour=folds+drape+easeFit*ease(1460,1340,y)
  const neck=ease(1450,1507,y)
  if(design){
   // Anchor the shoulder seam. The lower edge and every detail on this
   // surface (including zipper and piping) follow the same edited profile.
   const widthScale=1+(design.fit-1+layerChoices[design.layer][1])*ease(1440,1270,y)
   const hipEase=Math.max(0,design.length-1)*.48*ease(1130,952,y)
   x*=widthScale+hipEase
   z*=widthScale+hipEase
   y-=565*(design.length-1)*ease(1380,944,y)
  }
  return [x*mix(width,1+(build-1)*.44,neck)+contour*sin(a),
   y+3*sin(a*3)*bump(y-944,47)-neck*f*19,
   z*(1+(build-1)*mix(.93-.23*hem,.29,neck))+contour*cos(a)+chest*f+6*b*bump(x,35)*(1-hem)]
 },72,4)
 if(design&&design.layer!=='base'){
  const extension=design.layer==='outer'?54:30
  sheet('Undershirt',finish('Inner knit','#eee9df',.91),72,9,(u,v)=>{
   const [x,y,z]=tee(tau*u,944)
   return [x*.991,y+24-(24+extension)*v,z*.991]
  },{ring:true,flip:true})
 }
 for(const y of [947,952])cord('Turned hem',rib,series(71,i=>offset(tee,tau*i,y,.4)).slice(0,-1),.85,true)
 const collar=(a,t)=>{
  const [x,y,z]=tee(a,1501+8*t-2*cos(a))
  const lift=1.2+2*sin(t*PI)
  return [x+sin(a)*lift,y+1.7,z+cos(a)*lift]
 }
 sheet('Crew collar',rib,72,7,(u,t)=>collar(u*tau,t),{ring:true})
 for(const side of [-1,1]){
  cord('Front raglan stitch',inset,series(26,t=>offset(tee,side*(.75+.72*t),1476-153*t,.7)),1.45)
  cord('Side panel',inset,series(34,t=>offset(tee,side*(1.42-.12*sin(t*PI)),945+385*t,.65)),1.5)
 }
 if(long)sheet('Waist ribbing',rib,72,9,(u,v)=>offset(tee,tau*u,944+40*v,1.5),{ring:true})
 if(jacket){
  sheet('Standing collar',inset,72,12,(u,v)=>{
   const a=tau*u,[x,y,z]=collar(a,0)
   return [x*(1-.13*v),y+32*v,z+3*cos(a)*sin(PI*v)]
  },{ring:true})
  for(const side of [-1,1]){
   cord('Welt pocket',rib,series(30,t=>offset(tee,side*(.5+.36*t),1004+164*t,2)),5)
   sheet('Chest stripe',trim,32,4,(u,v)=>offset(tee,side*1.29*u,1314+26*v+55*u,1.6),{flip:side<0})
  }
 }
 if(jacket||vest){
  const seam=series(82,t=>offset(tee,0,948+553*t,3))
  if(jacket)seam.push([0,seam.at(-1)[1]+32,seam.at(-1)[2]])
  cord('Zip binding',rib,seam,8)
  cord('Zipper',trim,seam.map(([x,y,z])=>[x,y,z+6]),2.4)
  const [x,y,z]=seam.at(-1)
  oval('Zip pull',trim,x,y-13,z+10,5,14,3)
 }
 if(crew){
  // Contrast bands on a varsity crewneck.
  for(const [y,h] of [[1240,10],[1262,52],[1326,10]])
   sheet('Chest stripe',y===1262?rib:trim,72,8,(u,v)=>offset(tee,tau*u,y+h*v,1.6),{ring:true})
 }
 if(vest){
  for(const side of [-1,1]){
   const place=(u,y,d)=>offset(tee,side*(.16+.68*u),y,d)
   sheet('Vest pocket',inset,20,20,(u,v)=>place(u,1216+148*v,1+10*(sin(u*PI)*sin(v*PI))**.25),{flip:side<0})
   sheet('Pocket flap',rib,20,6,(u,v)=>place(u,1336+34*v-13*sin(u*PI),2+13*sin(u*PI)**.3),{flip:side<0})
   oval('Pocket snap',trim,...place(.5,1340,16),6,6,4)
  }
 }
 if(outfit==='tee')for(let i=0;i<2;i++)
  sheet('Reflective detail',trim,7,6,(u,v)=>offset(tee,.39+.059*i+.091*u+.042*v,1369+8*i+5*v,.95))

 for(const side of [-1,1]){
  const tag=side===1?'Left ':'Right ',flip=side<0
  const c=cos(.55),s=sin(.55),pivotX=177*span,pivotY=1424
  function arm(x,y,z){
   const bend=46*ease(-304,-592,y)
   return [side*(pivotX+x*c-y*s),pivotY+x*s+y*c,z+bend]
  }
  if(!long)loft(tag+'arm',tone,[
   [-589,17,25,-26],[-570,19,29,-30],[-554,21,31,-32],[-541,21,31,-34],
   [-506,24,34,-37],[-454,32,42,-41],[-405,40,49,-45],[-373,42,50,-47],
   [-346,39,43,-49],[-318,36,34,-52],[-303,39,36,-49],[-268,42,46,-49],
   [-222,48,59,-53],[-184,51,65,-57],[-140,54,63,-61],[-100,55,58,-60]
  ],(x,y,z,a)=>{
   const muscle=2.5*cos(a*3+.9)*bump(y+400,89)+1.5*sin(a*5)*bump(y+500,50)
   const extensor=film?film.definition*(1.8*cos(5*a+.007*y)*bump(y+427,93)
    +1.1*cos(9*a+.015*y)*bump(y+529,42)+2.8*cos(2*a)*bump(y+211,57)):0
   const shape=mix(1+(build-1)*.23,arms,ease(-561,-481,y))
   return arm(shape*x+(muscle+extensor)*sin(a),y,shape*z+(muscle+extensor)*cos(a))
  },film?64:40,4,flip)
  // Model the long sleeve in place of the hidden arm to avoid clipping
  // through at the elbow, including at the extremes of the build slider.
  const forearm=long?[
   [-576,29,40,-38],[-538,30,42,-40],[-524,40,55,-52],[-503,43,57,-56],
   [-470,44,57,-54],[-412,49,62,-59],[-370,52,62,-62],[-337,51,58,-67],
   [-310,50,53,-66],[-286,52,58,-65],[-215,57,69,-65]
  ]:[]
  const sleeve=loft(tag+(long?'long sleeve':'short sleeve'),vest?rib:crew?fabric:inset,[
   ...forearm,
   [-166,60,72,-71],[-160,60,72,-71],[-152,59,71,-70],[-120,62,73,-71],
   [-76,67,77,-73],[-34,72,80,-77],[0,71,78,-76],[23,65,72,-72],[42,52,63,-64],
   [56,36,46,-49],[64,16,24,-25],[66,3,6,-7]
  ],(x,y,z,a)=>{
   const fold=long?3*sin(y*.12+3*sin(a))*(bump(y+315,50)+bump(y+500,35)):0
   const fit=long?mix(1+(build-1)*.23,arms,ease(-538,-470,y)):arms
   const point=arm((x+fold*sin(a))*fit,y,(z+2.5*cos(a*4+.3)*bump(y+133,52)+fold*cos(a))*fit)
   // Drop the crown of the sleeve into the raglan seam and roll the
   // outside down the arm instead of a round cap above the shoulder.
   if(film)point[1]-=(26+11*ease(-10,43,x))*ease(-100,48,y)
   return point
  },48,4,flip)
  const cuff=(a,y,d)=>{
   const [x,h,z]=sleeve(a,y)
   return [x+side*c*d*sin(a),h+s*d*sin(a),z+d*cos(a)]
  }
  const wrist=long?-575:-165
  sheet(tag+'sleeve trim',rib,48,long?5:3,(u,v)=>cuff(tau*u,wrist+(long?36:10)*v,.99),{ring:true,flip})
  cord(tag+'sleeve piping',trim,series(48,i=>cuff(tau*i,wrist+8,1.6)).slice(0,-1),1.1,true)
  if(jacket)for(const a of [1.31,1.68])
   sheet(tag+'sleeve stripe',trim,4,84,(u,v)=>cuff(a+.16*u,-538+575*v,1.5),{flip})
  // The palm's breadth runs obliquely across the wrist. The thumb opposes the
  // index finger and the other fingers curl progressively toward the palm.
  function hand(v,y,u){
   const turn=.38*ease(-563,-638,y),factor=1+(build-1)*.23
   return arm((v*cos(turn)-u*sin(turn))*factor,y,(u*cos(turn)+v*sin(turn))*factor)
  }
  const palm=(v,y,u)=>{
   if(film){
    let ridges=0
    for(let k=0;k<4;k++){
     const x=(28-18.5*k)*mix(.45,1,ease(-572,-649,y))
     ridges+=bump(u-x,3.4)*(1.35*bump(y+619,32)+2.3*bump(y+652,8))
    }
    const thenar=3.8*bump(u-22,13)*bump(y+615,25)
    v+=film.definition*(ridges*ease(0,9,v)-thenar*ease(0,-12,v))
   }
   return hand(v,y,u)
  }
  loft(tag+'palm',tone,[[-674,7,27,-21],[-666,13,36,-29],[-650,16,40,-38],
   [-629,19,41,-38],[-607,21,38,-33],[-586,19,32,-29],[-563,18,27,-27]],palm,film?64:28,film?7:4,flip)
  for(let i=0;i<4;i++){
   const u=28-18.5*i,knuckle=-653+[-2,-5,0,10][i],len=[76,84,78,65][i],w=[9.3,9.7,9.1,8][i]
   const finger=(v,y,k)=>{
    const f=(knuckle-y)/len
    if(film){
     const joint=bump(f-.41,.092)+.73*bump(f-.68,.07)
     const crease=bump(f-.44,.019)+bump(f-.7,.016)
     v+=film.definition*(joint*ease(0,6,v)+.78*crease*ease(0,-5,v))
    }
    return hand(v+3-3*f-(10+3*i)*f*f,y,u+k+f*(3-i*2.5))
   }
   loft(tag+['index','middle','ring','little'][i]+' finger',tone,
    [[1,.12],[.98,.53],[.93,.76],[.81,.81],[.68,.85],[.57,.8],[.43,.95],[.36,.9],[.22,.92],[.05,1],[0,.98],[-.12,.88]]
     .map(([t,r])=>[knuckle-len*t,w*r,w*r,-w*r]),finger,film?22:16,film?5:3,flip)
   sheet(tag+'nail',nails,10,6,(a,b)=>{
    const y=knuckle-len*(.963-.148*b)
    const v=(a-.5)*1.05*(.5+.5*sin(b*PI)**.3)
    return finger(w*(.80-.15*v*v+.05*b),y,v*w)
   },{flip:!flip})
  }
  loft(tag+'thumb',tone,[[-669,2,59,55,-30],[-666,7,65,48,-28],[-656,10,69,47,-26],
   [-642,11,66,43,-25],[-631,11,62,37,-23],[-616,13,53,19,-17],[-600,13,40,6,-11],[-582,9,28,5,-8]],
   hand,20,4,flip)
 }
 // Pants join at the inseam. Closed lower leg loops progressively open into
 // mirrored half-sections of the pelvis, sharing front and rear centre lines.
 bounds.legs=root.children.length
 if(keepLower)retain(saved.legs,previous.children.length)
 else{
  const trouser=profile([
   [104,44,48,-52,121],[129,45,50,-54,121],[146,47,53,-57,121],[164,54,53,-60,120],
   [178,51,59,-61,119],[190,52,55,-59,119],[218,50,57,-60,117],[275,57,63,-73,115],
   [328,64,69,-87,113],[376,64,72,-82,110],[420,59,78,-65,107],[454,58,87,-58,105],
   [484,59,90,-55,103],[507,59,88,-56,101],[533,62,82,-64,100],[581,66,84,-74,97],
   [654,72,95,-87,94],[746,80,98,-104,90],[803,86,96,-119,86],[845,87,99,-129,87],
   [875,88,105,-133,88],[915,87,106,-126,87],[972,80,102,-116,80],[1008,75,94,-109,75]
  ])
  for(const side of [-1,1]){
   const tag=side===1?'Left ':'Right ',flip=side<0
   // A trouser row shares its height, so work out the row terms once.
   let row,t,fit,q,ankleFold,kneeFold,thighFold
   const leg=(u,y,d=0)=>{
    const [,w,f,b,cx]=trouser(y)
    if(y!==row){
     row=y;t=ease(803,879,y);fit=legs*(1-.065*ease(902,944,y));q=cos(PI*t/2)
     ankleFold=bump(y-171,42);kneeFold=bump(y-503,47);thighFold=bump(y-586,197)
    }
    const a=PI*(.5+(u-.5)*(2-t))
    const outer=(cx+w)*fit,inner=(cx-w)*(1-t)
    const fold=(2.3*sin(y*.141+4*sin(a))+2*cos(y*.11-2*a))*ankleFold
     +2.7*sin(y*.136+4*sin(a))*kneeFold+1.3*cos(5*a+y*.014)*thighFold
    const x=inner+(outer-inner)*(sin(a)+q)/(1+q)
    const z=((f+b)+(f-b)*cos(a))/2*fit
    return [side*(x+(fold+d)*sin(a)*ease(0,22,x)),y,z+(fold+d)*cos(a)]
   }
   sheet(tag+'joggers',bottoms,56,125,(u,v)=>leg(u,104+904*v),{flip})
   if(vest){
    sheet(tag+'cargo pocket',panel,18,16,(u,v)=>leg(.31+.24*u,604+152*v,1+13*(sin(u*PI)*sin(v*PI))**.24),{flip})
    sheet(tag+'cargo flap',binding,18,6,(u,v)=>leg(.31+.24*u,718+42*v,2+15*sin(u*PI)**.24),{flip})
   }
   sheet(tag+'ankle ribbing',binding,48,7,(u,v)=>leg(u,104+39*v,1.1),{flip})
   sheet(tag+'articulated knee',panel,33,14,(u,v)=>leg(.064+.36*u,415+114*v+31*u-15*sin(PI*u),.95),{flip})
   cord(tag+'outside seam',binding,series(91,t=>leg(.47,143+808*t,.56)),1.35)
   cord(tag+'pocket binding',binding,series(29,t=>leg(.425-.19*t,810+143*t,1.2)),3.1)
   cord(tag+'pocket tape',panel,series(29,t=>leg(.435-.19*t,810+143*t,1.2)),1.6)
   for(let i=0;i<2;i++)cord(tag+'cuff accent',panel,series(48,t=>leg(t,115+6*i,1.3)).slice(0,-1),1,true)

   // Trainers use a rounded toe box and a separate heel cup, sole and laces.
   const ankle=121*legs
   function foot(x,y,z){
    const a=.094
    return [side*(ankle+x*cos(a)+z*sin(a)),y,z*cos(a)-x*sin(a)]
   }
   const shoeShape=(x,y,z,a)=>{
    const width=.78+.22*ease(-1,-.88,cos(a))-.22*bump(z-33,50)+.31*bump(z-140,54)
    const toe=1-.13*ease(160,204,z)
    return foot(x*width*toe-4*ease(98,196,z),y+6*ease(151,204,z),z)
   }
   loft(tag+'outsole',binding,[[0,52,194,-81],[3,55,201,-84],[9,56,202,-85]],
    shoeShape,52,2,flip)
   loft(tag+'midsole',sole,[[7,56,202,-85],[12,57,204,-85],[23,56,202,-84],[29,53,197,-81]],
    (x,y,z,a)=>shoeShape(x,y+6*ease(24,-76,z)*ease(7,26,y),z,a),52,3,flip)
   const upper=loft(tag+'knit trainer',sneaker,[[24,52,195,-80],[40,52,191,-81],[52,50,181,-80],
    [59,49,157,-79],[64,47,114,-78],[76,47,88,-76],[93,46,68,-73],[108,46,57,-68],[120,42,46,-62]],
    (x,y,z,a)=>shoeShape(x,y,z,a),56,4,flip)
   for(const s of [-1,1]){
    cord(tag+'heel piping',fabric,series(26,t=>upper(s*(1.08+1.27*t),33+44*t)),3.8)
    cord(tag+'toe seam',binding,series(24,t=>upper(s*(.15+.95*t),46-13*t)),1.45)
    cord(tag+'eyelet stay',binding,series(24,t=>upper(s*.52,61+45*t)),3.8)
   }
   for(let i=0;i<6;i++){
    const y=64+i*7.3
    cord(tag+'lace',lace,series(12,t=>{
     const p=upper(.55*(2*t-1),y+4*(t-.5)*(i%2?1:-1))
     return [p[0],p[1]+1.5,p[2]+3.3-1.6*(2*t-1)**4]
    }),1.7)
   }
   cord(tag+'ankle binding',binding,series(56,i=>upper(tau*i,112)).slice(0,-1),4,true)
  }
 }
 if(portrait){
  portraitSkin(root,scale,traits,fresh)
  bindSkinDiffusion(root,scale,fresh)
 }
 regions.set(root,bounds)
 return root
}
