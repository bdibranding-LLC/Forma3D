import * as T from 'three'

// Measurements in millimetres, exported in metres. The subject faces +Z.
const {sin,cos,sqrt,exp,abs,max,min,PI}=Math
const clamp=(n,a,b)=>max(a,min(n,b))
const mix=(a,b,t)=>a+(b-a)*t
const ease=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const bump=(d,width)=>exp(-((d/width)**2))
const series=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n))
const vector=p=>new T.Vector3(...p)
const tau=2*PI

// Shape-preserving cubic interpolation through measured cross sections.
function profile(rows){
 const last=rows.length-1
 const slopes=rows.map((row,i)=>row.map((v,k)=>{
  const a=rows[i-1],b=rows[i+1]
  const l=a?(v-a[k])/(row[0]-a[0]):0, r=b?(b[k]-v)/(b[0]-row[0]):0
  return i===0?r:i===last?l:l*r<=0?0:2*l*r/(l+r)
 }))
 return y=>{
  let i=0
  while(i<last-1&&rows[i+1][0]<y)i++
  const a=rows[i],b=rows[i+1],h=b[0]-a[0],t=clamp((y-a[0])/h,0,1),s=1-t
  return a.map((v,k)=>mix(v,b[k],t*t*(3-2*t))+h*t*s*(s*slopes[i][k]-t*slopes[i+1][k]))
 }
}

export function bodyModel({height=1.78,build=1,shoulders=1,shirt='#28746f',skin='#af7455'}={}){
 for(const [v,lo,hi] of [[height,1.5,2.1],[build,.8,1.2],[shoulders,.8,1.2]])
  if(!Number.isFinite(v)||v<lo||v>hi)throw Error('Check body measurements.')
 for(const c of [shirt,skin])if(typeof c!=='string'||!/^#[\da-f]{6}$/i.test(c))throw Error('Choose a six-digit color.')
 const root=new T.Group()
 root.name='Studio athlete'
 const scale=height/1780
 const finish=(name,color,roughness=.78)=>new T.MeshStandardMaterial({name,color,roughness,metalness:0})
 const shade=(color,amount)=>new T.Color(color).multiplyScalar(amount)
 const tone=finish('Skin',skin,.62),earShade=finish('Ear relief',shade(skin,.67))
 const lip=finish('Lips',new T.Color(skin).multiply(new T.Color(1,.58,.68)),.53)
 const shadow=finish('Creases',shade(skin,.17)),brow=finish('Brows','#302320')
 const hair=finish('Close crop','#251f20',.9),iris=finish('Iris','#4e3328',.75)
 const lash=finish('Pupil','#120f12',.73),white=finish('Sclera','#d4c3af',.59)
 const nails=finish('Nails',new T.Color(skin).lerp(new T.Color('#e7b8a2'),.3),.44)
 const fabric=finish('Jersey',shirt),rib=finish('Ribbed edges',shade(shirt,.54))
 const inset=finish('Raglan panels',shade(shirt,.78)),trim=finish('Reflective tape','#b7d8cd',.41)
 const bottoms=finish('Track pants','#283243'),binding=finish('Seams','#1c2531')
 const panel=finish('Knee panels','#303b4b'),sole=finish('Shoe rubber','#dfded3')
 const sneaker=finish('Knit sneakers','#384553'),lace=finish('Laces','#e7e5db')
 const arms=1+(build-1)*.78,waist=1+(build-1)*.93,legs=1+(build-1)*.7
 const span=1+(shoulders-1)*.85+(build-1)*.22
 function mesh(name,g,mat){
  g.scale(scale,scale,scale)
  const obj=new T.Mesh(g,mat)
  obj.name=name
  obj.castShadow=obj.receiveShadow=true
  root.add(obj)
  return obj
 }
 function sheet(name,mat,n,m,fn,{ring=false,flip=false,caps=false}={}){
  const pos=[],idx=[],stride=ring?n:n+1
  const tri=(a,b,c)=>flip?idx.push(a,c,b):idx.push(a,b,c)
  for(let j=0;j<=m;j++){
   for(let i=0;i<stride;i++)pos.push(...fn(i/n,j/m))
   if(!j)continue
   for(let i=0;i<n;i++){
    const a=(j-1)*stride+i,b=(j-1)*stride+(i+1)%stride
    tri(a,b,b+stride);tri(a,b+stride,a+stride)
   }
  }
  if(caps)for(const edge of [0,m]){
   const center=new T.Vector3(),c=pos.length/3
   for(let i=0;i<n;i++)center.add(new T.Vector3().fromArray(pos,3*(edge*stride+i)))
   pos.push(...center.divideScalar(n).toArray())
   for(let i=0;i<n;i++){
    const a=edge*stride+i,b=edge*stride+(i+1)%n
    if(edge)tri(c,a,b);else tri(c,b,a)
   }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx)
  g.computeVertexNormals()
  return mesh(name,g,mat)
 }
 function loft(name,mat,rows,shape=(x,y,z)=>[x,y,z],n=40,steps=4,flip=false){
  const read=profile(rows)
  // Each row gives height, half width, front, back and optional lateral offset.
  const point=(a,y)=>{
   const [,w,f,b,x=0]=read(y)
   return shape(x+w*sin(a),y,(f+b+(f-b)*cos(a))/2,a)
  }
  const m=(rows.length-1)*steps
  sheet(name,mat,n,m,(u,v)=>{
   const k=v*(rows.length-1),i=min(rows.length-2,Math.floor(k))
   return point(tau*u,mix(rows[i][0],rows[i+1][0],k-i))
  },{ring:true,flip,caps:true})
  return point
 }
 function cord(name,mat,points,r,closed=false){
  const curve=new T.CatmullRomCurve3(points.map(vector),closed)
  mesh(name,new T.TubeGeometry(curve,points.length*2,r,7,closed),mat)
 }
 function oval(name,mat,x,y,z,w,h,d,angle=0){
  const g=new T.SphereGeometry(1,24,16)
  g.scale(w,h,d);g.rotateZ(angle);g.translate(x,y,z)
  mesh(name,g,mat)
 }

 // Head, jaw, neck and landmarks. The cheek and lips follow the same surface
 // as the nasal bridge and orbital rims so profile views retain their depth.
 const head=profile([
  [1547,8,82,65],[1551,23,92,35],[1565,44,98,-12],[1584,59,94,-36],
  [1607,67,96,-63],[1628,72,95,-81],[1645,76,92,-92],[1664,75,90,-99],
  [1682,75,94,-101],[1701,77,90,-99],[1719,77,84,-95],[1737,73,74,-86],
  [1754,61,57,-70],[1766,44,37,-50],[1772,26,18,-33],[1775,3,-5,-10]
 ])
 const facial=(x,y)=>{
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
  const cosA=sqrt(max(0,1-(x/w)**2))
  return (f+b+(f-b)*cosA**(1/factor))/2+facial(x,y)*ease(0,.55,cosA)
 }
 function skull(a,y){
  const [,w,f,b]=head(y),x=w*sin(a)
  return [x,y,cos(a)>0?face(x,y):(f+b+(f-b)*cos(a))/2]
 }
 sheet('Head sculpt',tone,144,126,(u,v)=>skull(tau*u,1547+228*v),{ring:true,caps:true})
 loft('Neck',tone,[[1448,78,48,-58],[1490,62,43,-61],[1523,53,46,-69],[1553,52,46,-66],
  [1586,54,49,-64],[1620,55,46,-64]],(x,y,z,a)=>{
   const tendon=bump(abs(sin(a))-.52-.0025*(y-1520),.13)*max(0,cos(a))
   return [x*(1+(build-1)*.44),y,z+tendon*3+4*bump(x,12)*bump(y-1533,8)]
  })
 // Short textured crop with a shaped temple and edge-up.
 sheet('Hair',hair,128,54,(u,v)=>{
  const a=tau*u,front=cos(a)
  const line=1644+70*front+14*bump(front+.97,.27)-17*bump(front-.41,.105)
   +19*bump(front-.14,.2)+5*bump(front-.8,.13)+1.2*sin(a*8)
  const y=mix(line,1775,v),[x,,z]=skull(a,y)
  const lift=ease(0,.055,v),fade=ease(1775,1757,y)
  const grain=(.34*sin(a*61+y*.61)+.31*sin(a*83-y*.55)+.23*sin(a*34+y*1.04))*fade
  return [x+sin(a)*(1.7+lift*(2+grain))*fade,y+5*ease(1700,1775,y),z+cos(a)*(1.7+lift*(2.5+grain))*fade]
 },{ring:true,caps:true})
 for(const side of [-1,1]){
  const tag=side===1?'Left ':'Right '
  const at=(x,y,d=0)=>[side*x,y,face(x,y)+d]
  oval(tag+'ear',tone,76*side,1642,-2,12,30,16,-side*.16)
  oval(tag+'ear concha',earShade,79*side,1645,7,8,20,8,-side*.15)
  cord(tag+'helix',tone,series(18,t=>{
   const a=-1.3+t*4.8
   return [(77+9*cos(a)+3*sin(a))*side,1644+25*sin(a),12-2*cos(a)]
  }),2.7)
  cord(tag+'antihelix',tone,[[78*side,1635,14],[81*side,1641,15],[80*side,1650,15],[76*side,1658,14]],1.9)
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
   sheet(tag+(upper?'upper':'lower')+' eyelid',tone,36,8,rim,{flip:(upper?1:-1)!==side})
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
 const seam=x=>1592+1.9*(x/24)**2+.8*bump(x,4)
 for(const upper of [false,true]){
  sheet(upper?'Upper lip':'Lower lip',lip,60,8,(u,v)=>{
   const x=u*48-24,w=.02+.98*sin(PI*u)**.9
   const h=upper?5+1.9*bump(abs(x)-6,4)-1.4*bump(x,3):-7
   const y=seam(x)+v*h*w
   return [x,y,face(x,y)+.38+w*(1-v+1.8*sin(v*PI))]
  },{flip:!upper})
 }
 cord('Mouth',shadow,series(42,t=>{const x=t*48-24,y=seam(x);return [x,y,face(x,y)+.55+sin(PI*t)**.9]}),.57)

 const offset=(point,a,y,d)=>{const [x,h,z]=point(a,y);return [x+d*sin(a),h,z+d*cos(a)]}
 const tee=loft('Performance tee',fabric,[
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
  const contour=folds+drape
  const neck=ease(1450,1507,y)
  return [x*mix(width,1+(build-1)*.44,neck)+contour*sin(a),
   y+3*sin(a*3)*bump(y-944,47)-neck*f*19,
   z*(1+(build-1)*mix(.93-.23*hem,.29,neck))+contour*cos(a)+chest*f+6*b*bump(x,35)*(1-hem)]
 },72,4)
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
 // A small pair of reflective darts catches the key light.
 for(let i=0;i<2;i++)sheet('Reflective detail',trim,7,6,(u,v)=>offset(tee,.39+.059*i+.091*u+.042*v,1369+8*i+5*v,.95))

 for(const side of [-1,1]){
  const tag=side===1?'Left ':'Right ',flip=side<0
  const c=cos(.55),s=sin(.55),pivotX=177*span,pivotY=1424
  function arm(x,y,z){
   const bend=46*ease(-304,-592,y)
   return [side*(pivotX+x*c-y*s),pivotY+x*s+y*c,z+bend]
  }
  loft(tag+'arm',tone,[
   [-589,17,25,-26],[-570,19,29,-30],[-554,21,31,-32],[-541,21,31,-34],
   [-506,24,34,-37],[-454,32,42,-41],[-405,40,49,-45],[-373,42,50,-47],
   [-346,39,43,-49],[-318,36,34,-52],[-303,39,36,-49],[-268,42,46,-49],
   [-222,48,59,-53],[-184,51,65,-57],[-140,54,63,-61],[-100,55,58,-60]
  ],(x,y,z,a)=>{
   const muscle=2.5*cos(a*3+.9)*bump(y+400,89)+1.5*sin(a*5)*bump(y+500,50)
   const shape=mix(1+(build-1)*.23,arms,ease(-561,-481,y))
   return arm(shape*x+muscle*sin(a),y,shape*z+muscle*cos(a))
  },40,4,flip)
  const sleeve=loft(tag+'short sleeve',inset,[
   [-166,60,72,-71],[-160,60,72,-71],[-152,59,71,-70],[-120,62,73,-71],
   [-76,67,77,-73],[-34,72,80,-77],[0,71,78,-76],[23,65,72,-72],[42,52,63,-64],
   [56,36,46,-49],[64,16,24,-25],[66,3,6,-7]
  ],(x,y,z,a)=>arm(x*arms,y,(z+2.5*cos(a*4+.3)*bump(y+133,52))*arms),48,4,flip)
  const cuff=(a,y,d)=>{
   const [x,h,z]=sleeve(a,y)
   return [x+side*c*d*sin(a),h+s*d*sin(a),z+d*cos(a)]
  }
  sheet(tag+'sleeve trim',rib,48,3,(u,v)=>cuff(tau*u,-165+10*v,.99),{ring:true,flip})
  cord(tag+'sleeve piping',trim,series(48,i=>cuff(tau*i,-157,1.6)).slice(0,-1),1.1,true)
  // The palm's breadth runs obliquely across the wrist. The thumb opposes the
  // index finger and the other fingers curl progressively toward the palm.
  function hand(v,y,u){
   const turn=.38*ease(-563,-638,y),factor=1+(build-1)*.23
   return arm((v*cos(turn)-u*sin(turn))*factor,y,(u*cos(turn)+v*sin(turn))*factor)
  }
  loft(tag+'palm',tone,[[-674,7,27,-21],[-666,13,36,-29],[-650,16,40,-38],
   [-629,19,41,-38],[-607,21,38,-33],[-586,19,32,-29],[-563,18,27,-27]],hand,28,4,flip)
  for(let i=0;i<4;i++){
   const u=28-18.5*i,knuckle=-653+[-2,-5,0,10][i],len=[76,84,78,65][i],w=[9.3,9.7,9.1,8][i]
   const finger=(v,y,k)=>{
    const f=(knuckle-y)/len
    return hand(v+3-3*f-(10+3*i)*f*f,y,u+k+f*(3-i*2.5))
   }
   loft(tag+['index','middle','ring','little'][i]+' finger',tone,
    [[1,.12],[.98,.53],[.93,.76],[.81,.81],[.68,.85],[.57,.8],[.43,.95],[.36,.9],[.22,.92],[.05,1],[0,.98],[-.12,.88]]
     .map(([t,r])=>[knuckle-len*t,w*r,w*r,-w*r]),finger,16,3,flip)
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
  const leg=(u,y,d=0)=>{
   const [,w,f,b,cx]=trouser(y),t=ease(803,879,y)
   const a=PI*(.5+(u-.5)*(2-t))
   const fit=legs*(1-.065*ease(902,944,y))
   const outer=(cx+w)*fit,inner=(cx-w)*(1-t),q=cos(PI*t/2)
   const fold=(2.3*sin(y*.141+4*sin(a))+2*cos(y*.11-2*a))*bump(y-171,42)
    +2.7*sin(y*.136+4*sin(a))*bump(y-503,47)+1.3*cos(5*a+y*.014)*bump(y-586,197)
   const x=inner+(outer-inner)*(sin(a)+q)/(1+q)
   const z=((f+b)+(f-b)*cos(a))/2*fit
   return [side*(x+(fold+d)*sin(a)*ease(0,22,x)),y,z+(fold+d)*cos(a)]
  }
  sheet(tag+'joggers',bottoms,56,125,(u,v)=>leg(u,104+904*v),{flip})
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
 return root
}
