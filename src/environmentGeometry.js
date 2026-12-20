import {BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial} from 'three'
import {normalizeEnvironment} from './environmentSettings.js'

// Keep the assemblies portable. Each surface is a single ordinary indexed
// mesh, including repeated planks and trees. No shaders or texture files.
class Surface {
  constructor(name, material = {}) {
    this.name = name
    this.material = material
    this.points = []
    this.colors = []
    this.indices = []
  }
  vertex(point, color) {
    const index = this.points.length / 3
    this.points.push(...point)
    this.colors.push(Math.min(1,color.r), Math.min(1,color.g), Math.min(1,color.b))
    return index
  }
  triangle(a,b,c,tint,tip=tint) {
    this.indices.push(this.vertex(a,tint),this.vertex(b,tint),this.vertex(c,tip))
  }
  quad(a,b,c,d,tint,top=tint) {
    const i = this.vertex(a,tint)
    this.vertex(b,tint)
    this.vertex(c,top)
    this.vertex(d,top)
    this.indices.push(i,i+1,i+2, i,i+2,i+3)
  }
  box(x0,x1,y0,y1,z0,z1,tint,openTop=false) {
    const a=[x0,y0,z0], b=[x1,y0,z0], c=[x1,y0,z1], d=[x0,y0,z1]
    const e=[x0,y1,z0], f=[x1,y1,z0], g=[x1,y1,z1], h=[x0,y1,z1]
    this.quad(a,b,c,d,tint)
    this.quad(b,a,e,f,tint)
    this.quad(d,c,g,h,tint)
    this.quad(a,d,h,e,tint)
    this.quad(c,b,f,g,tint)
    if (!openTop) this.quad(e,h,g,f,tint)
  }
  finish(parent, role, ground=false) {
    if (!this.indices.length) return
    const geometry = new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(this.points,3))
    geometry.setAttribute('color',new Float32BufferAttribute(this.colors,3))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    const material = new MeshStandardMaterial({name:this.name,vertexColors:true,roughness:.83,...this.material})
    const mesh = new Mesh(geometry,material)
    mesh.name = this.name
    mesh.userData.role = role
    mesh.castShadow = !material.transparent
    mesh.receiveShadow = true
    if (ground) mesh.userData.ground = true
    parent.add(mesh)
  }
}

function random(seed) {
  let state = seed
  return () => {
    state = (Math.imul(1664525,state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

const tone = (color, light) => color.clone().multiplyScalar(light)
const mix = (a,b,t) => a+(b-a)*t

function parquet(room, {width,depth,floorColor}) {
  const boards = new Surface('Oak planks',{roughness:.55})
  const base = new Surface('Foundation')
  const wood = new Color(floorColor)
  const rand = random(397)
  const w = width/2, d = depth/2
  base.box(-w,w,-.16,0,-d,d,tone(wood,.45),true)
  base.finish(room,'Floor')
  // The seams and the wood share one continuous walking surface at y=0.
  const rows = Math.round(depth/.18)
  for (let row=0; row<rows; row++) {
    const z0 = row*depth/rows-d, z1 = (row+1)*depth/rows-d
    let start = -w
    while (start<w) {
      const end = start + (start===-w ? .38+rand()*1.3 : 1.25+rand()*.88)
      const stop = end>w-.28 ? w : end
      const color = tone(wood,.78+.43*rand())
      const seam = tone(color,.38)
      const x = start+.006, z = z0+.006
      boards.quad([start,0,z0],[start,0,z1],[x,0,z1],[x,0,z0],seam)
      boards.quad([x,0,z0],[x,0,z],[stop,0,z],[stop,0,z0],seam)
      // Vary the grain along the length, with slight taper across each board.
      const band = z+.03+rand()*.1
      const tint = tone(color,.92+rand()*.16)
      boards.quad([x,0,z],[x,0,band],[stop,0,band+.012],[stop,0,z],color,tint)
      boards.quad([x,0,band],[x,0,z1],[stop,0,z1],[stop,0,band+.012],tint,color)
      start = stop
    }
  }
  boards.finish(room,'Floor',true)
}

const jamb = .038, casing = .036

// The origin is the hinge pin at floor height. Keep a 5 mm reveal around
// the jambs so the far corner clears the frame through the whole swing.
function hingedDoor(wall,left,right,height,angle,paint) {
  const width = right-left, gap = .005, back = -gap-.044
  const door = new Group()
  door.name = 'Door'
  door.userData.role = 'Door'
  door.userData.openingDegrees = angle
  door.position.set(left,0,casing+gap)
  door.rotation.y = -angle*Math.PI/180
  wall.add(door)
  const leaf = new Surface('Door leaf',{roughness:.58})
  const hardware = new Surface('Door hardware',{metalness:.55,roughness:.34})
  const bronze = new Color('#B48748')
  leaf.box(gap,width-gap,.012,height-gap,back,-gap,paint)
  for (const side of [1,-1]) {
    // The two faces have matching raised panels with bevelled edges.
    const face = (x,y,z) => [side>0?x:width-x,y,side>0?-gap+z:back-z]
    for (const [a,b] of [[.11,width/2-.054],[width/2+.054,width-.11]]) {
      for (const [low,high] of [[.17,.86],[.98,height-.12]]) {
        const frame = (i,z) => [face(a+i,low+i,z),face(b-i,low+i,z),
          face(b-i,high-i,z),face(a+i,high-i,z)]
        const outer=frame(0,0), edge=frame(.012,.012), inner=frame(.03,.003)
        for (let i=0;i<4;i++) {
          const j=(i+1)%4
          leaf.quad(outer[i],outer[j],edge[j],edge[i],paint)
          leaf.quad(edge[i],edge[j],inner[j],inner[i],tone(paint,.89))
        }
        leaf.quad(...inner,tone(paint,.95))
      }
    }
    // Backplate, spindle and lever, with the grip pointing toward the hinge.
    const x=width-.073
    function fitting(x0,x1,y0,y1,z0,z1) {
      if (side>0) hardware.box(x0,x1,y0,y1,z0-gap,z1-gap,bronze)
      else hardware.box(x0,x1,y0,y1,back-z1,back-z0,bronze)
    }
    fitting(x-.025,x+.025,.918,1.075,0,.008)
    fitting(x-.012,x+.012,.998,1.022,.008,.052)
    fitting(x-.13,x+.012,.998,1.022,.052,.07)
  }
  for (const y of [.22,1.02,height-.25]) {
    const lo=ring(10,0,0,y,0,gap), hi=ring(10,0,0,y+.1,0,gap)
    for (let i=0;i<lo.length;i++) {
      const j=(i+1)%lo.length
      hardware.quad(lo[i],lo[j],hi[j],hi[i],bronze)
      hardware.triangle(lo[j],lo[i],[0,y,0],bronze)
      hardware.triangle(hi[i],hi[j],[0,y+.1,0],bronze)
    }
    hardware.box(0,.032,y+.01,y+.09,-gap,-.002,bronze)
  }
  leaf.finish(door,'Door')
  hardware.finish(door,'Door')
}

const thickness = .15
function buildWall(parent, p, side) {
  const wall = new Group()
  wall.userData.role = 'Walls'
  const w = p.width/2, d = p.depth/2, h = p.height
  const width = (side ? p.depth : p.width)-thickness
  const start = side ? 0 : -thickness
  if (side) {
    wall.name = 'Side wall'
    wall.position.set(-w+thickness,0,d)
    wall.rotation.y = Math.PI/2
  } else {
    wall.name = 'Rear wall'
    wall.position.set(-w+thickness,0,-d+thickness)
  }
  parent.add(wall)
  // Both walls are built in local coordinates with +Z facing the room.
  const plaster = new Surface('Plaster')
  const trim = new Surface('Millwork',{roughness:.65})
  const paint = new Color(p.wallColor), ivory = new Color(p.trimColor)
  const panel = tone(paint,.78)
  const opening = side ? p.door : p.window
  const center = side ? width*.38 : width/2
  const span = side ? 1.05 : width*.6
  const left = center-span/2, right = center+span/2
  const bottom = side ? 0 : .87
  const top = side ? 2.14 : h-.29
  function block(a,b,y0,y1) {
    plaster.box(a,b,y0,y1,-thickness,0,paint)
  }
  if (!opening) block(start,width,0,h)
  else {
    block(start,left,0,h)
    block(right,width,0,h)
    block(left,right,top,h)
    if (bottom) block(left,right,0,bottom)
    // Deep reveals, casings, lintel and a stepped cap.
    for (const x of [left,right]) {
      trim.box(x-jamb,x+jamb,bottom,top-.028,-thickness+.005,casing,ivory)
      const edge = x===left ? x-.065 : x+.065
      trim.box(edge-.027,edge+.027,bottom,top-.028,0,.026,ivory)
    }
    trim.box(left-.092,right+.092,top-.028,top+.075,-thickness+.005,.04,ivory)
    trim.box(left-.12,right+.12,top+.075,top+.102,-.02,.058,ivory)
    if (side && p.doorLeaf) hingedDoor(wall,left+jamb,right-jamb,top-.028,p.doorAngle,ivory)
    if (!side) {
      trim.box(left-.14,right+.14,bottom-.04,bottom+.017,-thickness+.005,.116,ivory)
      trim.box(left-.085,right+.085,bottom-.102,bottom-.04,0,.045,ivory)
      const panes = Math.max(2,Math.round(span/.8))
      const rows = Math.max(2,Math.round((top-bottom)/.78))
      for (let i=1;i<panes;i++) {
        const x = left+span*i/panes
        const size = i*2===panes ? .031 : .017
        trim.box(x-size,x+size,bottom,top,-.1,-.035,ivory)
      }
      for (let i=1;i<rows;i++) {
        const y = mix(bottom,top,i/rows)
        trim.box(left,right,y-.017,y+.017,-.096,-.03,ivory)
      }
      const glass = new Surface('Window glass',{
        side:DoubleSide,roughness:.18,transparent:true,opacity:.37,depthWrite:false,
      })
      glass.quad([left,bottom,-.065],[right,bottom,-.065],[right,top,-.065],[left,top,-.065],
        new Color('#ABC8CC'),new Color('#E0F3FF'))
      glass.finish(wall,'Window')
    }
  }
  function band(a,b,y0,y1,projection,color) {
    // Butt the side mouldings against the back instead of overlapping caps.
    trim.box(a,side && b===width ? b-projection : b,y0,y1,0,projection,color)
  }
  function panelling(a,b) {
    band(a,b,0,.13,.047,ivory)
    band(a,b,.13,.158,.035,ivory)
    band(a,b,.158,.65,.014,panel)
    const count = Math.max(1,Math.round((b-a)/.56))
    for (let i=0;i<count;i++) {
      const x = mix(a,b,(i+.5)/count)
      trim.box(x-.02,x+.02,.158,.65,.014,.027,tone(paint,.89))
    }
    band(a,b,.65,.692,.03,ivory)
    band(a,b,.692,.719,.052,ivory)
  }
  if (side && opening) {
    panelling(0,left-.092)
    panelling(right+.092,width)
  } else panelling(0,width)
  band(0,width,h-.12,h-.066,.036,ivory)
  band(0,width,h-.066,h-.039,.064,ivory)
  band(0,width,h-.039,h,.088,ivory)
  plaster.finish(wall,'Walls')
  trim.finish(wall,'Walls')
}

const clamp = x => Math.max(0,Math.min(1,x))
function smooth(t) {
  t = clamp(t)
  return t*t*(3-2*t)
}

function noiseField(seed) {
  const rand = random(seed)
  const samples = Array.from({length:32*32},rand)
  return (x,z) => {
    const ix=Math.floor(x), iz=Math.floor(z)
    const t=smooth(x-ix), s=smooth(z-iz), i=iz*32+ix
    return mix(mix(samples[i],samples[i+1],t),mix(samples[i+32],samples[i+33],t),s)
  }
}

function hills(root, p) {
  const {width,depth,relief,seed} = p
  const nx=Math.min(100,Math.ceil(width*3)), nz=Math.min(100,Math.ceil(depth*3))
  const soil = new Surface('Soil strata')
  const land = new Surface('Meadow')
  const grass = new Color(p.groundColor)
  const moss = grass.clone().multiply(new Color('#94B295'))
  const granite = new Color('#968E80')
  const noise = noiseField(seed)
  const at = (x,z) => z*(nx+1)+x
  const grid = []
  // Broad ridges at the back frame a level clearing. Fade the foreground
  // towards the viewer so subjects in the middle stay visible from Fit.
  for (let z=0;z<=nz;z++) {
    for (let x=0;x<=nx;x++) {
      const u=x/nx, v=z/nz
      const radius=Math.hypot(u-.5,v-.5)
      const edge=smooth((radius-.16)/.33)
      const far=1-.83*smooth((v-.32)/.63)
      const broad=noise(u*4.5,v*4.5), detail=noise(u*13,v*13)
      const altitude=edge*far*(.08+.78*broad+.14*detail)
      const point=[width*(u-.5),relief*altitude,depth*(v-.5)]
      grid.push(point)
      const color=tone(grass,.68+.38*detail+.18*noise(7*u,7*v))
      color.lerp(moss,smooth(.58*edge+.9*noise(5*u+9,5*v+9)-.37))
      color.lerp(granite,.8*smooth((altitude-.38)/.35)*Math.min(1,relief))
      land.vertex(point,color)
      if (x && z) {
        const a=at(x-1,z-1), b=at(x-1,z), c=at(x,z), d=at(x,z-1)
        land.indices.push(a,b,c, a,c,d)
      }
    }
  }
  land.finish(root,'Ground',true)
  const border=[]
  for (let k=0;k<nz;k++) border.push(grid[at(0,k)])
  for (let k=0;k<nx;k++) border.push(grid[at(k,nz)])
  for (let k=nz;k>0;k--) border.push(grid[at(nx,k)])
  for (let k=nx;k>0;k--) border.push(grid[at(k,0)])
  const base=-Math.min(1.6,.05*Math.min(width,depth))
  const dark=new Color('#574538'), clay=new Color('#946C4E')
  const sod=tone(grass,.56)
  for (let i=0;i<border.length;i++) {
    const a=border[i], b=border[(i+1)%border.length]
    const foot=([x,,z])=>[x,base,z]
    const rim=([x,y,z])=>[x,y+.21*base,z]
    soil.quad(foot(a),foot(b),rim(b),rim(a),dark,clay)
    soil.quad(rim(a),rim(b),b,a,sod,grass)
  }
  const w=width/2, d=depth/2
  soil.quad([-w,base,-d],[w,base,-d],[w,base,d],[-w,base,d],dark)
  soil.finish(root,'Ground')
  // Sample the actual two triangles per cell, so even a small trunk on
  // a steep slope touches the mesh between grid vertices.
  return (x,z) => {
    const sx=nx*clamp(x/width+.5), sz=nz*clamp(z/depth+.5)
    const i=Math.min(nx-1,Math.floor(sx)), j=Math.min(nz-1,Math.floor(sz))
    const u=sx-i, v=sz-j
    const a=grid[at(i,j)][1], b=grid[at(i,j+1)][1], c=grid[at(i+1,j+1)][1], d=grid[at(i+1,j)][1]
    return u>v ? a*(1-u)+d*(u-v)+c*v : a*(1-v)+b*(v-u)+c*u
  }
}

function ring(count, angle, x,y,z, radius, rand) {
  return Array.from({length:count},(_,i)=>{
    const a=angle+2*Math.PI*i/count
    const r=rand ? radius*(.8+.2*rand()) : radius
    return [x+Math.sin(a)*r,y,z+Math.cos(a)*r]
  })
}

function forest(root,p,height) {
  if (!p.trees) return
  const wood = new Surface('Bark')
  const leaves = new Surface('Firs')
  const bark = new Color('#805335')
  const green = new Color(p.treeColor)
  const rand = random(p.seed+181)
  const {width,depth} = p
  const size = Math.min(1.35,.065*Math.min(width,depth),.24*Math.sqrt(width*depth/p.trees))
  const planted=[]
  for (let tree=0;tree<p.trees;tree++) {
    // Sample a few sites around the edge, preferring space between trees.
    // Preserve a viewing corridor in front of the central clearing.
    let x,z,best=-1
    for (let i=0;i<12;i++) {
      const u=rand()-.5
      const v=Math.abs(u)<.33 ? -.5+.18*rand() : rand()-.5
      const tx=u*(width-2*size), tz=v*(depth-2*size)
      const distance=planted.reduce((min,[px,pz])=>Math.min(min,(px-tx)**2+(pz-tz)**2),9*size*size)
      if (distance>best) {best=distance;x=tx;z=tz}
    }
    planted.push([x,z])
    const y=height(x,z), near=1-.33*smooth(z*2/depth)
    const r=Math.min(size,Math.sqrt(best)*.72)*(.62+.38*rand())*near
    const h=(3.7+1.6*rand())*r
    const color=tone(green,.75+rand()*.83)
    const trunk=ring(6,0,x,y-r*.27,z,r*.123)
    const top=ring(6,0,x,y+.42*h,z,r*.085)
    for (let i=0;i<6;i++) {
      const j=(i+1)%6
      wood.quad(trunk[i],trunk[j],top[j],top[i],bark)
      wood.triangle(trunk[j],trunk[i],[x,trunk[0][1],z],bark)
    }
    for (let layer=0;layer<3;layer++) {
      const base=y+h*(.225+layer*.18)
      const cone=ring(8,rand()*Math.PI,x,base,z,r*(1-.18*layer),rand)
      const peak=[x,y+h*(.68+layer*.16),z]
      const shade=tone(color,.31)
      const light=tone(color,1.08+layer*.33)
      for (let i=0;i<8;i++) {
        const j=(i+1)%8
        const edge=tone(color,(.55+.11*layer)*(.87+.23*rand()))
        leaves.triangle(cone[i],cone[j],peak,edge,light)
        leaves.triangle(cone[j],cone[i],[x,base-r*.11,z],shade)
      }
    }
  }
  wood.finish(root,'Trees')
  leaves.finish(root,'Trees')
}

function details(root,p,height) {
  const {width,depth} = p
  const scale = Math.min(1.6,.045*Math.min(width,depth))
  const stone = new Surface('Granite')
  const tufts = new Surface('Meadow grasses',{side:DoubleSide})
  const rockColor = new Color('#948D86')
  const grass = new Color(p.groundColor)
  const tips = grass.clone().lerp(new Color('#ECBD69'),.36)
  const rand = random(p.seed+977)
  const stones = random(p.seed+2999)
  const clusters = Math.min(40,Math.round(Math.sqrt(width*depth)*.64))
  for (let i=0;i<clusters;i++) {
    const angle=rand()*Math.PI*2, radius=.25+rand()*.17
    const x=width*radius*Math.sin(angle), z=depth*radius*Math.cos(angle)
    const r=(.28+.5*rand())*scale
    if (p.rocks) for (let k=0;k<3;k++) {
      const size=r*(1-k*.3)
      const a=angle+2.4*k
      const px=x+Math.sin(a)*r*k*.77, pz=z+Math.cos(a)*r*k*.77
      const y=height(px,pz)
      const foot=ring(6,a,px,y-.26*size,pz,size,stones)
      const rim=ring(6,a+.32,px,y+.57*size,pz,size*.77,stones)
      const top=[px+.12*size,y+size*(.71+stones()*.47),pz]
      const edge=tone(rockColor,.79+stones()*.42)
      for (let j=0;j<6;j++) {
        const m=(j+1)%6
        stone.quad(foot[j],foot[m],rim[m],rim[j],tone(edge,.51),edge)
        stone.triangle(rim[j],rim[m],top,edge,tone(edge,1.2))
        stone.triangle(foot[m],foot[j],[px,foot[0][1],pz],tone(edge,.51))
      }
    }
    for (let k=0;k<12;k++) {
      const a=rand()*Math.PI*2, spread=(.55+rand())*scale
      const px=x+Math.sin(a)*spread, pz=z+Math.cos(a)*spread
      const y=height(px,pz)-.035*scale
      const blade=scale*(.12+.21*rand())
      for (let j=0;j<4;j++) {
        const angle=a+j*1.82, dx=Math.sin(angle)*blade, dz=Math.cos(angle)*blade
        tufts.triangle([px-.13*dz,y,pz+.13*dx],[px+.13*dz,y,pz-.13*dx],
          [px+.47*dx,y+blade*(.64+.36*rand()),pz+.47*dz],tone(grass,.45),tips)
      }
    }
  }
  stone.finish(root,'Rocks')
  tufts.finish(root,'Grass')
}

function buildTerrain(root,p) {
  const height=hills(root,p)
  forest(root,p,height)
  details(root,p,height)
}

export function createEnvironment(settings) {
  const p = normalizeEnvironment(settings)
  const root = new Group()
  if (p.kind==='room') {
    root.name = 'Room'
    parquet(root,p)
    buildWall(root,p,false)
    buildWall(root,p,true)
  } else {
    root.name = 'Terrain'
    buildTerrain(root,p)
  }
  return root
}
