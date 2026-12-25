import {Color,Vector3} from 'three'

const tau=2*Math.PI
const bark=new Color('#48382B'),lichen=new Color('#566034')
const point=([x,y,z],a,d,h,w=0)=>[x+Math.cos(a)*d-Math.sin(a)*w,y+h,z+Math.sin(a)*d+Math.cos(a)*w]
function along(path,t){
 const u=(path.length-1)*t,i=Math.min(path.length-2,Math.floor(u))
 return path[i].map((v,k)=>v+(path[i+1][k]-v)*(u-i))
}

// Joined rings give even very thin stems a round silhouette in side light.
// Keep the longitudinal ridges in register between rings on old trunks.
function stem(surface,tone,path,base,tip,hue,sides=4,rand){
 const up=new Vector3(0,1,0),axis=new Vector3(),across=new Vector3(),side=new Vector3()
 const rings=path.length-1
 const flutes=Array.from({length:sides},()=>rand?.()??.5)
 if(rand)up.set(0,0,1)
 let last
 for(let i=0;i<=rings;i++){
  const t=i/rings,p=path[i]
  axis.fromArray(path[Math.min(rings,i+1)]).sub(new Vector3(...path[Math.max(0,i-1)])).normalize()
  across.crossVectors(up,axis).normalize()
  side.crossVectors(axis,across)
  const start=surface.points.length/3
  for(let k=0;k<sides;k++){
   const groove=flutes[k],s=tau*k/sides
   const radius=(base*(1-t)+tip*t)*(.86+.28*groove+(rand?.()??.5)*.08)
   const pos=new Vector3(...p).addScaledVector(across,radius*Math.cos(s)).addScaledVector(side,radius*Math.sin(s))
   const moss=rand&&Math.sin(t*11+s)+rand()*1.7>1.95
   const color=rand?tone(moss?lichen:hue,(.45+groove*.94)*(.36+1.1*rand())):hue
   surface.vertex(pos.toArray(),color)
   if(i){
    const j=(k+1)%sides
    surface.indices.push(last+k,last+j,start+k,last+j,start+j,start+k)
   }
  }
  last=start
 }
}

// The arch along the vein and the rolled edges give each blade two
// independent curvatures. Shared vertices keep highlights continuous.
function blade(leaves,rand,tone,origin,a,length,width,rise,droop,hue,n,flex){
 const tilt=(rand()-.5)*1.35,bend=(rand()-.5)*.56
 const root=leaves.vertex(origin,tone(hue,.4))
 leaves.flex.push(0,flex)
 let last
 for(let i=1;i<n;i++){
  const t=i/n,bow=Math.sin(Math.PI*t),w=width*bow**.76*(.81+.24*rand())
  const start=leaves.points.length/3
  for(const f of [-1,0,1]){
   const y=length*(t*rise-t*t*droop)+w*(tilt*f-.27*Math.abs(f))
   const v=point(origin,a,t*length,y,f*w+bend*length*t*t)
   leaves.vertex(v,tone(hue,(.67+.43*t)*(f ? .74+rand()*.34 : 1.18)))
   leaves.flex.push(0,flex+.36*t)
  }
  for(let j=0;j<2;j++){
   if(i===1)leaves.indices.push(root,start+j,start+j+1)
   else leaves.indices.push(last+j,start+j,last+j+1,last+j+1,start+j,start+j+1)
  }
  last=start
 }
 const end=leaves.vertex(point(origin,a,length,length*(rise-droop),bend*length),tone(hue,1.25))
 leaves.flex.push(0,flex+.36)
 leaves.indices.push(last,end,last+1,last+1,end,last+2)
}

export function broadleaf(wood,leaves,rand,tone,x,y,z,h,r,green,moss,count){
 // Reserve fine detail for the inner grove. Limit branches and leaf
 // subdivisions per tree when a terrain contains hundreds of plantings.
 const inner=Math.hypot(x,z)<4.2
 const fine=inner&&count<=64,medium=count<=90
 const near=z>0&&z<2.6&&Math.abs(x)<1.4
 const spin=tau*rand(),lean=near?(x<0?Math.PI:0):spin
 const foot=[x,y,z],height=h*(1.08+.29*rand())
 const trunk=t=>point(foot,lean,r*((near ? .63 : .23)*t+.065*Math.sin(5*t)),height*t,.11*r*Math.sin(7*t))
 const radius=r*(near ? .077 : .107+rand()*.074)
 const rows=fine?19:medium?9:5
 const path=Array.from({length:rows+1},(_,i)=>trunk((i-1)/(rows-1)))
 stem(wood,tone,path,radius,.015*r,bark,fine?12:medium?7:5,rand)
 const budget=Math.min(1,44/count)
 const branches=Math.round((fine?25:16)*budget)+5
 const rings=fine?5:medium?3:2
 for(let k=0;k<branches;k++){
  const t=.17+.83*(k+rand())/branches
  const a=spin+2.4*k+rand()*.8
  const base=along(path,(1+(rows-1)*t)/rows)
  // Let the two banks grow outwards around the path at head height.
  const tight=near&&base[1]<2.4&&Math.cos(a)*Math.sign(x)<0
  const span=r*(.59+.68*rand())*(tight ? .33 : 1)*(.75+.33*Math.sin(t*Math.PI))
  const lift=.24+.75*rand(),sweep=(rand()-.5)*.7
  const at=u=>point(base,a,span*u,span*u*(lift-.58*u*u),span*sweep*u*u)
  const twig=[base,at(.35),at(.69),at(1)]
  const fern=medium&&k%6===0
  stem(wood,tone,twig,r*(fern ? .009 : .021),r*.003,fern?lichen:bark,3)
  const hue=tone(rand()<.23?moss:green,.43+1.47*rand()**2)
  const pairs=fern?9:medium?4:2
  for(let j=0;j<2*pairs;j++){
   const u=.26+.74*(j+rand()*.6)/(2*pairs)
   const direction=a+(j%2?1:-1)*(1.69-u+rand()*.41)
   const length=r*(fern ? .42*(1-.65*u) : .29+.32*rand())*(tight ? .49 : near ? .76 : 1)
   const width=length*(fern ? .113 : .16+.13*rand())
   blade(leaves,rand,tone,along(twig,u),direction,length,width,.08+.87*rand(),.35+.8*rand(),
      tone(hue,.69+.74*rand()),fern?3:rings,u*.48)
  }
  if(fine&&k%7===1){
   const tip=along(twig,.85),drop=Math.min(tip[1]-y,.64+rand()*.93)
   const trail=Array.from({length:11},(_,j)=>point(tip,a,Math.sin(j*.7)*.035,-j*drop/10,Math.sin(j)*.02))
   stem(wood,tone,trail,.005,.002,lichen,3)
   for(let j=1;j<11;j++)blade(leaves,rand,tone,trail[j],2.4*j,.06+rand()*.08,.039,.24,.92,hue,3,j*.043)
  }
 }
 if(fine){
  const vine=Array.from({length:39},(_,k)=>{
   const t=k/44
   return point(trunk(t),spin+17*t,radius*(1.12-.88*t),0)
  })
  stem(wood,tone,vine,.011,.004,lichen,4)
  for(let j=1;j<vine.length;j++){
   blade(leaves,rand,tone,vine[j],spin+17*j/44+(j%2 ? .73 : -.73),.08+rand()*.11,.055,.26,.98,moss,4,.09)
  }
 }
}
