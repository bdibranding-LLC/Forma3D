import {digits,phalanges,handOrigin} from './slateDigits.js'

// Measured joint centres in millimetres on the grounded, Y-up LOD0 scans.
// Anatomical left is positive X. The scans have very different bind poses.
// Keep the joints in the measured pose and rotate out of it in the solver.
const juniper={
 Hips:[-12,883,-53],Spine:[-9,993,-41],Chest:[-6,1120,-36],UpperChest:[0,1260,-39],
 Neck:[-2,1402,-32],Head:[-3,1511,-8],Belly:[-9,1044,-68],Ribs:[0,1194,-80],
 RightShoulder:[-55,1338,-46],RightUpperArm:[-147,1325,-74],RightLowerArm:[-181,1055,-97],RightHand:[-216,862,-52],
 LeftShoulder:[55,1338,-20],LeftUpperArm:[158,1326,4],LeftLowerArm:[167,1056,43],LeftHand:[166,862,96],
 RightUpperLeg:[-94,858,-63],RightLowerLeg:[-86,492,-52],RightFoot:[-49,100,-52],RightToes:[-37,21,68],
 LeftUpperLeg:[70,864,-38],LeftLowerLeg:[99,496,-100],LeftFoot:[123,106,-286],LeftToes:[121,22,-171]
}
const slate={
 Hips:[8,949,-63],Spine:[7,1057,-54],Chest:[5,1208,-45],UpperChest:[2,1350,-49],
 Neck:[1,1510,-50],Head:[0,1610,-6],Belly:[5,1101,-111],Ribs:[3,1282,-112],
 RightShoulder:[-78,1465,-53],RightUpperArm:[-211,1435,-46],RightLowerArm:[-238,1177,-18],RightHand:[-74,980,120],
 LeftShoulder:[81,1463,-44],LeftUpperArm:[216,1431,-28],LeftLowerArm:[237,1171,16],LeftHand:[64,1008,149],
 RightUpperLeg:[-93,927,-67],RightLowerLeg:[-116,538,-46],RightFoot:[-164,98,-99],RightToes:[-211,34,60],
 LeftUpperLeg:[110,926,-72],LeftLowerLeg:[136,537,-47],LeftFoot:[184,98,-106],LeftToes:[238,34,46]
}

export const sides=['Right','Left']
// Keep the measured clasp for older scenes that use the 24-bone skin.
const released={...slate,RightLowerArm:[-263,1175,38],LeftLowerArm:[263,1175,38],
 RightHand:handOrigin(-1),LeftHand:handOrigin(1)}
export const anatomy=(name,clasped=false)=>name==='Juniper'?juniper:clasped?slate:released
// Ankle centres at mid-stance. Both the clip solver and optional scene
// contact solver use these offsets from the root, in millimetres.
export function scanFootprint(name,side,crouch=0){
 const sign=side==='Left'?1:-1,first=name==='Juniper'
 return [(first?-8:6)+sign*((first?72:133)+crouch*32),
  anatomy(name)[side+'Foot'][1],first?-100+23*sign:-110]
}
export const parentOf={
 Hips:null,Spine:'Hips',Chest:'Spine',UpperChest:'Chest',Neck:'UpperChest',Head:'Neck',Belly:'Spine',Ribs:'Chest'
}
for(const side of sides){
 const chain=(start,names)=>{
  for(const end of names){
   parentOf[side+end]=start
   start=side+end
  }
 }
 chain('UpperChest',['Shoulder','UpperArm','LowerArm','Hand'])
 chain('Hips',['UpperLeg','LowerLeg','Foot','Toes'])
}
// The palm cage and the joint centres must undergo the same transform.
export function scanHandPoint(name,sign,[x,y,z]){
 const origin=anatomy(name)[sign<0?'RightHand':'LeftHand']
 const size=name==='Juniper'?.835:1
 return [origin[0]+sign*size*x,origin[1]-size*y,origin[2]+size*z]
}

export const joints=Object.keys(parentOf)
for(const side of sides)for(const digit of digits){
 const hand=side+'Hand'
 for(let i=1;i<=3;i++){
  const key=hand+digit+i
  parentOf[key]=i>1?hand+digit+(i-1):hand
  const sign=side==='Left'?1:-1,pivot=phalanges[digit][i-1]
  released[key]=scanHandPoint('Slate',sign,pivot)
  juniper[key]=scanHandPoint('Juniper',sign,pivot)
 }
}
const articulated=Object.keys(parentOf)
export const jointsFor=name=>name==='Slate'||name==='Juniper'?articulated:joints

export function smooth(value){
 const x=Math.min(1,Math.max(0,value))
 return x*x*(3-2*x)
}
export const ramp=(x,a,b)=>smooth((x-a)/(b-a))

// A section through Juniper's torso and forearm is separated by the
// plane abs(x) + k*z = distance, interpolated between these landmarks.
const contacts=[
 [[702,180,0],[786,189,0],[824,196,0],[855,194,0],[885,203,-.16],
  [920,206,-.35],[955,200,-.36],[983,195,-.36],[1005,204,-.56],[1030,200,-.60],
  [1060,202,-.85],[1090,199,-.92],[1120,186,-.78],[1150,181,-.69],[1185,172,-.52],
  [1210,174,-.55],[1240,164,-.5],[1305,139,-.30],[1380,109,-.22]],
 [[710,186,1.27],[830,187,1.17],[885,186,1.07],[920,164,.78],[955,157,.64],
  [983,150,.55],[1005,139,.34],[1030,134,.19],[1060,127,-.16],[1090,128,.13],
  [1120,127,-.07],[1150,132,0],[1185,135,.27],[1210,138,.23],[1240,145,.25],
  [1270,152,.43],[1315,136,.31],[1380,111,.24]]
]

function armField(x,y,z){
 if(y<696||y>1430)return 0
 const a=Math.abs(x)
 if(x>0&&y<863)return ramp(z,57,71)*ramp(a,70,105)
 const rows=contacts[+(x>0)]
 let i=1
 while(i<rows.length-1&&rows[i][0]<y)i++
 const p=rows[i-1],q=rows[i],t=Math.min(1,Math.max(0,(y-p[0])/(q[0]-p[0])))
 const interp=k=>p[k]+(q[k]-p[k])*t
 const band=4+37*ramp(y,1210,1334)
 return ramp(a+z*interp(2)-interp(1),-band,band)*ramp(y,1420,1339)
}

// Diffuse across adjacent triangles, never across an air gap. The atlas
// splits vertices along UV seams. Weld those copies for the solve only.
export function juniperSleeves(p,triangles){
 const n=p.length/3,weights=new Float32Array(n),weld=new Uint32Array(n)
 const ids=new Map(),degree=new Uint32Array(n),sum=new Float32Array(n),active=[]
 for(let v=0;v<n;v++){
  const x=1000*p[3*v],y=1000*p[3*v+1],z=1000*p[3*v+2]
  if(y<690||y>1580){weld[v]=v;continue}
  const key=Math.round(x*100)+131072*(Math.round(y*100)+262144*Math.round(z*100))
  const other=ids.get(key)
  if(other!=null){weld[v]=other;continue}
  ids.set(key,v)
  active.push(v)
  weld[v]=v
  weights[v]=armField(x,y,z)
 }
 const edges=[]
 for(let i=0;i<triangles.length;i+=3){
  const a=weld[triangles[i]],b=weld[triangles[i+1]],c=weld[triangles[i+2]]
  if(!weights[a]&&!weights[b]&&!weights[c]&&(p[3*a+1]<.7||p[3*a+1]>1.57))continue
  edges.push(a,b,c)
  degree[a]+=2;degree[b]+=2;degree[c]+=2
 }
 for(let k=0;k<20;k++){
  sum.fill(0)
  for(let j=0;j<edges.length;j+=3){
   const a=edges[j],b=edges[j+1],c=edges[j+2]
   sum[a]+=weights[b]+weights[c]
   sum[b]+=weights[c]+weights[a]
   sum[c]+=weights[a]+weights[b]
  }
  for(const v of active)if(degree[v])weights[v]+=.8*(sum[v]/degree[v]-weights[v])
 }
 for(let v=0;v<n;v++)weights[v]=weights[weld[v]]
 return {weights,weld}
}

// Keep the four strongest weights. Cumulative rounding guarantees a
// normalized integer sum of 65535, including at clothing seams.
export function influenceBuffer(n){
 const joint=new Uint8Array(n*4),weight=new Uint16Array(n*4)
 const ids=new Uint8Array(4),values=new Float64Array(4)
 function add(i,w){
  if(w<=values[3])return
  let at=3
  while(at&&w>values[at-1]){
   values[at]=values[at-1];ids[at]=ids[at-1];at--
  }
  values[at]=w;ids[at]=i
 }
 function finish(v){
  const sum=values[0]+values[1]+values[2]+values[3]
  let previous=0,total=0
  for(let j=0;j<4;j++){
   total+=values[j]
   const current=Math.round(total/sum*65535)
   joint[4*v+j]=current>previous?ids[j]:0
   weight[4*v+j]=current-previous
   previous=current
  }
  values.fill(0)
 }
 return {joint,weight,add,finish}
}

const ids=Object.fromEntries(joints.map((key,i)=>[key,i]))
export function bindScan(name,p,arms){
 const first=name==='Juniper',n=p.length/3
 const {joint,weight,add,finish}=influenceBuffer(n)
 for(let v=0;v<n;v++){
  const x=1000*p[3*v],y=1000*p[3*v+1],z=1000*p[3*v+2],a=Math.abs(x)
  const arm=arms?.[v]??0
  if(arm){
   const side=x<0?ids.RightShoulder:ids.LeftShoulder
   const shoulder=first?ramp(y,1230,1355)*ramp(a,194,89):ramp(y,1325,1488)*ramp(a,289,110)
   const fore=first?ramp(y,1115,994):ramp(y,1245,1106)
   const hand=first?ramp((862-y)/.835,-34,16):ramp(y,906,852)
   add(side,arm*shoulder)
   add(side+1,arm*(1-shoulder)*(1-fore))
   add(side+2,arm*fore*(1-hand))
   add(side+3,arm*fore*hand)
  }
  const middle=first?42-.081*y:8
  const centre=ramp(Math.abs(x-middle),102,0)*(first?ramp(y,585,754):ramp(y,516,701))
  const leg=(1-arm)*(first?ramp(y,939,634):ramp(y,1034,578))*(1-centre*.35)
  if(leg){
   const width=1+87*(first?ramp(y,588,818):ramp(y,493,725))
   const left=ramp(x-middle,-width,width)
   const knee=first?ramp(y,565,431):ramp(y,624,452)
   const foot=first?ramp(y,203,122):ramp(y,175,85)
   for(let i=0;i<2;i++){
    const share=leg*(i?left:1-left)
    if(!share)continue
    const index=i?ids.LeftUpperLeg:ids.RightUpperLeg
    const toe=first?ramp(z,i?-209:28,i?-149:89):ramp(z,8,82)
    add(index,share*(1-knee))
    add(index+1,share*knee*(1-foot))
    add(index+2,share*foot*(1-toe))
    add(index+3,share*foot*toe)
   }
  }
  const body=1-arm-leg
  if(body>0){
   const lower=first?ramp(y,878,1025):ramp(y,962,1104)
   const mid=first?ramp(y,1024,1177):ramp(y,1100,1274)
   const upper=first?ramp(y,1154,1326):ramp(y,1242,1427)
   const neck=first?ramp(y,1351,1463):ramp(y,1453,1567)
   const head=first?ramp(y,1437,1525):ramp(y,1533,1631)
   const front=first?ramp(z,-129,22):ramp(z,-186,36)
   const belly=body*lower*(1-mid),chest=body*mid*(1-upper)
   add(ids.Hips,body*(1-lower))
   add(ids.Spine,belly*(1-front))
   add(ids.Belly,belly*front)
   add(ids.Chest,chest*(1-front))
   add(ids.Ribs,chest*front)
   add(ids.UpperChest,body*upper*(1-neck))
   add(ids.Neck,body*neck*(1-head))
   add(ids.Head,body*head)
  }
  finish(v)
 }
 return {joint,weight}
}
