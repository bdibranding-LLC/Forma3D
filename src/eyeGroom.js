import {Mesh,MeshStandardMaterial,BufferGeometry,BufferAttribute,Vector3,Box3,Sphere} from 'three'
import eyes from '../worker/eye_guides.json' with {type:'json'}
import whiskers from '../worker/mustache_guides.json' with {type:'json'}
import {facialHairColor,hasMustache} from './facialHair.js'
import {beardStyle} from './beardStyles.js'
import {cornerDepth} from './mouthCorners.js'
import {offsetAt} from './sculpt.js'
import {lowerOffsetAt,lowerControls} from './lowerFace.js'
import {headOffsetAt,proportions} from './proportion.js'
import {upperOffsetAt,upperControls} from './upperFace.js'

// Eight measured knots per hair. Radius in microns and reflected brightness
// precede the fixed point coordinates. The two sides alternate in each layer.
const knots=8, sides=5, indicesPerHair=(knots-1)*sides*6
const influence=[...proportions.slice(0,5),'neckLength',...upperControls.slice(2)]
const lipInfluence=[...proportions.slice(0,5),...lowerControls,'lipWidth','lipHeight','upperLip']
const guides={...eyes,...whiskers}
const ring=Array.from({length:sides},(_,j)=>[Math.cos(j*2*Math.PI/sides),Math.sin(j*2*Math.PI/sides)])

function layer(key){
 const data=guides[key], geometry=new BufferGeometry()
 const count=data.length*knots*sides
 const base=new Float32Array(count*3),colors=new Float32Array(count*3)
 const index=count>65535?new Uint32Array(data.length*indicesPerHair):new Uint16Array(data.length*indicesPerHair)
 let k=0
 for(let i=0;i<count;i++){
   const knot=Math.floor(i/sides)%knots
   const light=data[Math.floor(i/(knots*sides))][1]*.01*(.68+.42*knot/(knots-1))
   colors.fill(light,i*3,i*3+3)
   if(knot===knots-1)continue
   const next=(i+1)%sides===0?i+1-sides:i+1
   index[k++]=i;index[k++]=next;index[k++]=i+sides
   index[k++]=next;index[k++]=next+sides;index[k++]=i+sides
 }
 geometry.setAttribute('position',new BufferAttribute(base,3))
 geometry.setAttribute('normal',new BufferAttribute(new Float32Array(count*3),3))
 geometry.setAttribute('color',new BufferAttribute(colors,3))
 geometry.setIndex(new BufferAttribute(index,1))
 const mesh=new Mesh(geometry,new MeshStandardMaterial({roughness:.66,vertexColors:true}))
 mesh.name={brows:'Eyebrows',upper:'Upper lashes',lower:'Lower lashes'}[key]??key
 mesh.receiveShadow=true
 return mesh
}

function bend(mesh,key,s,stubble){
 const {position,normal}=mesh.geometry.attributes
 const points=position.array,normals=normal.array
 const path=Array.from({length:knots},()=>new Vector3())
 const tangent=new Vector3(),axis=new Vector3(),across=new Vector3(),n=new Vector3()
 const h=[],u=[],lower=[],lip=key.startsWith('mustache')
 const width=lip?(.45+.01*s.mustacheThickness):1
 let index=0
 for(const row of guides[key]){
   for(let j=0;j<knots;j++){
     const i=j*3+2,x=row[i]*.01,y=1650+row[i+1]*.01
     let z=row[i+2]*.01
     if(lip&&!key.startsWith('mustacheBare'))z=cornerDepth(x,y,z,j/7,!key.endsWith('Previous'),row[0]*.01)
     headOffsetAt(x,y,z,s,h)
     if(lip){
       lowerOffsetAt(x,y,z,s,lower)
       offsetAt(x,y,z,s,true,u)
       for(let k=0;k<3;k++)u[k]+=lower[k]
     }else if(key==='brows'||j===0)upperOffsetAt(x,y,z,s,u)
     // Curl is carried from the lid root. Extending a lash shouldn't bend
     // the tip back into the eye or enlarge an eye-opening adjustment.
     const length=lip?(stubble?-.0074:0):key==='brows'?0:s.lashLength*.00005
     path[j].set(x+h[0]+u[0]+length*(row[i]-row[2]),
       y+h[1]+u[1]+length*(row[i+1]-row[3]),
       z+h[2]+u[2]+length*(row[i+2]-row[4])).multiplyScalar(.001)
   }
   axis.set(0,1,0)
   if(key==='brows')axis.set(0,0,1)
   for(let j=0;j<knots;j++){
     tangent.subVectors(path[Math.min(j+1,knots-1)],path[Math.max(0,j-1)]).normalize()
     across.crossVectors(tangent,axis).normalize()
     axis.crossVectors(across,tangent).normalize()
     const radius=width*row[0]*1e-6*(1-.96*(j/(knots-1))**1.65)
     for(const [c,d] of ring){
       n.copy(axis).multiplyScalar(c).addScaledVector(across,d)
       const p=path[j]
       normals[index]=n.x;normals[index+1]=n.y;normals[index+2]=n.z
       points[index++]=p.x+radius*n.x;points[index++]=p.y+radius*n.y;points[index++]=p.z+radius*n.z
     }
   }
 }
 position.needsUpdate=normal.needsUpdate=true
 measure(mesh.geometry,points)
}

// The same box and sphere three.js computes, read straight from the array:
// a slider drag bends every hair on each step.
function measure(geometry,points){
 let a=Infinity,b=Infinity,c=Infinity,d=-Infinity,e=-Infinity,f=-Infinity
 for(let i=0;i<points.length;i+=3){
   const x=points[i],y=points[i+1],z=points[i+2]
   if(x<a)a=x
   if(x>d)d=x
   if(y<b)b=y
   if(y>e)e=y
   if(z<c)c=z
   if(z>f)f=z
 }
 const box=geometry.boundingBox??=new Box3(),sphere=geometry.boundingSphere??=new Sphere()
 box.min.set(a,b,c);box.max.set(d,e,f)
 const center=box.getCenter(sphere.center),cx=center.x,cy=center.y,cz=center.z
 let far=0
 for(let i=0;i<points.length;i+=3){
   const x=cx-points[i],y=cy-points[i+1],z=cz-points[i+2]
   far=Math.max(far,x*x+y*y+z*z)
 }
 sphere.radius=Math.sqrt(far)
}

export function syncFaceHair(entry,s,project,wire=false){
 let changed=false
 const prev=entry.eyeHair?.settings
 const moved=!prev||influence.some(k=>prev[k]!==s[k])
 const style=beardStyle(project),color=facialHairColor(project),stubble=style==='stubble'
 const lipKey=hasMustache(project)?(color||stubble?'mustacheBare':'mustache')+(project.matchedLips&&project.relaxedLips?'':'Previous'):null
 if(!prev){
   const meshes={}
   for(const key of Object.keys(eyes)){
     meshes[key]=layer(key)
     entry.group.add(meshes[key])
   }
   entry.eyeHair={meshes}
 }
 const hair=entry.eyeHair
 if(lipKey&&!hair.meshes[lipKey]){
   const lip=hair.meshes[lipKey]=layer(lipKey)
   entry.group.add(lip)
 }
 for(const [key,mesh] of Object.entries(hair.meshes)){
   mesh.material.wireframe=!!wire
   if(key.startsWith('mustache')){
     const active=key===lipKey && s.mustacheThickness>0
     if(active&&(!mesh.visible||hair.lipKey!==key||hair.stubble!==stubble||
       s.mustacheThickness!==prev?.mustacheThickness||lipInfluence.some(k=>prev?.[k]!==s[k]))){
       bend(mesh,key,s,stubble)
       const count=Math.round(guides[key].length*s.mustacheThickness/100*(stubble?.44:1))
       mesh.geometry.setDrawRange(0,count*indicesPerHair)
       mesh.userData.strandCount=count
       changed=true
     }
     if(mesh.visible!==active||hair.color!==color)changed=true
     mesh.material.color.set(color??'#54301b')
     mesh.visible=active
     continue
   }
   const brow=key==='brows'
   const density=brow?'browDensity':'lashDensity',tint=brow?'browColor':'lashColor'
   if(moved||(!brow&&s.lashLength!==prev.lashLength)){
     bend(mesh,key,s)
     changed=true
   }
   if(!prev||prev[tint]!==s[tint]||prev[density]!==s[density]){
     const count=2*Math.round(guides[key].length*s[density]/200)
     mesh.visible=!!count
     mesh.geometry.setDrawRange(0,count*indicesPerHair)
     mesh.material.color.set(s[tint]??(brow?'#422c20':'#281d18'))
     mesh.userData.strandCount=count
     changed=true
   }
 }
 Object.assign(hair,{settings:s,lipKey,stubble,color})
 return changed
}
