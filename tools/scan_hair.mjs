import {CatmullRomCurve3,Vector3,Box3} from 'three'

// The scan preserves bulk and colour but misses the fine silhouette. Trace
// the centre part and the locks that follow each shoulder. Control points
// are in mm, measured on the oriented Juniper mesh.
const guides=[
 [[-6,1652,83],[-23,1666,96],[-44,1651,91],[-55,1618,84],[-59,1579,73],[-66,1545,60],[-75,1508,40],[-91,1485,6]],
 [[-6,1660,83],[-25,1674,94],[-48,1653,88],[-63,1614,74],[-69,1575,64],[-76,1530,49],[-94,1498,23],[-112,1477,-17]],
 [[-7,1677,70],[-23,1685,78],[-53,1663,74],[-73,1621,55],[-82,1563,50],[-93,1523,33],[-117,1484,-13],[-111,1441,-43]],
 [[-4,1689,46],[-28,1696,54],[-53,1675,56],[-76,1635,36],[-88,1583,31],[-101,1521,4],[-113,1475,-36],[-102,1412,-65]],
 [[0,1696,21],[-20,1707,27],[-55,1684,24],[-77,1646,6],[-96,1570,-4],[-111,1515,-21],[-122,1441,-76],[-101,1404,-120]],
 [[-7,1652,82],[10,1665,100],[30,1656,103],[45,1630,98],[49,1598,97],[47,1550,96],[56,1516,90],[87,1479,73],[111,1448,49],[142,1411,37],[170,1406,37]],
 [[-8,1662,80],[14,1672,95],[40,1654,94],[56,1620,89],[60,1581,89],[59,1537,92],[77,1492,86],[106,1455,59],[149,1411,35],[170,1418,41]],
 [[-6,1678,65],[16,1684,85],[46,1663,81],[65,1628,78],[71,1575,80],[79,1524,86],[100,1479,74],[118,1440,47],[155,1410,28],[174,1422,30]],
 [[-4,1687,51],[20,1697,67],[50,1680,60],[73,1643,61],[84,1581,58],[90,1531,65],[111,1476,61],[130,1432,39],[163,1417,22],[176,1427,9]],
 [[0,1696,31],[17,1706,47],[52,1691,44],[78,1652,37],[94,1588,35],[105,1519,34],[121,1466,36],[150,1422,12],[176,1434,-14]],
 [[-3,1694,-4],[18,1711,19],[55,1693,17],[86,1654,12],[102,1584,11],[109,1526,7],[128,1466,14],[163,1426,-8],[178,1428,-21]]
]
export function scanLocks(strand){
 let seed=719
 const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 const wiggle=()=>rand()*2-1
 guides.forEach((guide,i)=>{
  const side=i<5?-1:1,other=guides[i===4||i===10?i-1:i+1]
  for(let g=0;g<32;g++){
   const part=rand(),phase=rand()*6.28,loose=g<6
   const fan=loose?19:4.5,drift=fan*wiggle(),bend=fan*wiggle()
   const root=wiggle()*4,spread=wiggle()*3,lum=.012+.106*rand()**3
   const curve=new CatmullRomCurve3(guide.map((p,k)=>{
    const a=new Vector3(...p).lerp(new Vector3(...other[Math.min(k,other.length-1)]),part)
    const u=k/(guide.length-1)
    a.x+=root+Math.sin(phase+u*8)*2+u*drift
    a.y+=spread+Math.sin(u*7+phase)*2
    a.z+=u*bend+2*wiggle()
    return a
   }))
   const samples=curve.getPoints(31)
   for(let f=0;f<(loose?4:14);f++){
    const x=wiggle()*(loose?5:2.3),z=wiggle()*3,p=rand()*6.28
    const length=32-Math.floor(rand()*(loose?14:4))
    const line=samples.slice(0,length).map(({x:a,y:b,z:c},k)=>{
     const u=k/31,fly=loose?Math.sin(Math.PI*u)*(9+4*Math.cos(phase+u*7)):0
     return [(a+x+side*fly+Math.sin(13*u+p)*1.25)*.001,(b+z*.8+fly*.6+Math.sin(16*u+p)*1.2)*.001,
      (c+z+fly+Math.cos(u*11+p)*1.2)*.001]
    })
    const value=lum*(.75+rand()*.62)
    strand(line,loose?.115+rand()*.062:.108+rand()*.1,[value,value*.58,value*.39])
   }
  }
 })
 // Sparse locks breaking away from the denser curtain beside the cheeks.
 for(const guides of [
  [[-4,1657,84],[22,1656,105],[43,1622,103],[44,1576,100],[38,1544,99],[44,1515,90],[71,1497,84]],
  [[-6,1667,75],[11,1661,104],[36,1639,106],[49,1600,102],[46,1565,100],[60,1509,96],[103,1463,68],[134,1410,43]],
  [[-8,1661,80],[-33,1652,98],[-52,1620,94],[-57,1585,83],[-53,1557,83],[-63,1516,60],[-94,1497,27]],
  [[-4,1660,82],[-37,1653,96],[-59,1612,86],[-65,1562,68],[-86,1503,47],[-95,1457,9],[-73,1404,5]]
 ]){
  const samples=new CatmullRomCurve3(guides.map(p=>new Vector3(...p))).getPoints(30)
  for(let k=0;k<48;k++){
   const amp=k<7?8:2.6,x=amp*wiggle(),z=amp*wiggle(),phase=rand()*6.28
   const line=samples.slice(0,20+Math.floor(rand()*12)).map((p,i)=>{
    const t=i/30,s=Math.sin(phase+9*t)
    return [(p.x+x+amp*s*.55)*.001,(p.y+z+s)*.001,(p.z+z+amp*Math.cos(8*t+phase)*.47)*.001]
   })
   strand(line,.085+.058*rand(),[.039,.019,.013])
  }
 }
}

// Tangent-aligned, tapered strips are actual geometry in the standalone
// GLB too. Store all fibres as one extra mesh for the real-time preview.
export function strandBuilder(){
 const position=[],normal=[],color=[],indices=[]
 const dir=new Vector3(),width=new Vector3(),n=new Vector3(),next=new Vector3(),v=new Vector3()
 const box=new Box3()
 function strand(path,mm,rgb){
  const roll=1.25*Math.sin(position.length*.893)
  for(let i=0;i<path.length;i++){
   const t=i/(path.length-1),r=mm*.0005*(1-.93*t**2)
   dir.fromArray(path[Math.min(path.length-1,i+1)]).sub(next.fromArray(path[Math.max(0,i-1)])).normalize()
    // Roll each strip around its tangent. Parallel camera-facing normals
    // on the whole groom would reflect the key as a single smooth patch.
    width.set(-dir.y,dir.x,0)
   if(width.lengthSq()<1e-5)width.set(1,0,0)
    width.normalize().applyAxisAngle(dir,roll+.3*Math.sin(6*t))
   n.crossVectors(dir,width).normalize()
   const j=position.length/3
   for(const side of [-1,1]){
    v.fromArray(path[i]).addScaledVector(width,r*side)
    box.expandByPoint(v)
    position.push(v.x,v.y,v.z)
    normal.push(n.x,n.y,n.z)
    color.push(...rgb)
   }
   if(i)indices.push(j-2,j,j-1,j-1,j,j+1)
  }
 }
 function append(json,data){
  if(!indices.length)return
  let offset=json.buffers[0].byteLength
  const pad=(4-offset%4)%4
  data.push(new Uint8Array(pad))
  offset+=pad
  function add(a,extra={}){
   const index=a instanceof Uint32Array
   const bufferView=json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:a.byteLength})-1
   data.push(a)
   offset+=a.byteLength
   return json.accessors.push({bufferView,componentType:index?5125:5126,type:index?'SCALAR':'VEC3',count:index?a.length:a.length/3,...extra})-1
  }
  const attributes={POSITION:add(new Float32Array(position),{min:box.min.toArray(),max:box.max.toArray()}),
   NORMAL:add(new Float32Array(normal)),COLOR_0:add(new Float32Array(color))}
  json.extensionsUsed=['KHR_materials_specular']
  const material=json.materials.push({name:'Fine hair',doubleSided:true,pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.68},
   extensions:{KHR_materials_specular:{specularFactor:.26}}})-1
  const mesh=json.meshes.push({name:'Fine hair',primitives:[{material,attributes,indices:add(new Uint32Array(indices))}]})-1
  json.scenes[0].nodes.push(json.nodes.push({mesh,name:'Fine hair'})-1)
  json.buffers[0].byteLength=offset
 }
 return {strand,append}
}
