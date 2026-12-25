// Reproject the visible fabric at each height onto the small missing
// patches behind Juniper's arms. The four strips share the lid atlas.
const centres=[
 [[780,-40],[835,-47],[895,-62],[975,-85],[1050,-97],[1105,-91],[1160,-82],[1240,-79],[1290,-75]],
 [[780,114],[830,106],[880,92],[948,71],[1004,55],[1050,46],[1105,40],[1155,31],[1240,26],[1290,18]]
]
function mid(left,y){
 const rows=centres[+left]
 let i=1
 while(i<rows.length-1&&rows[i][0]<y)i++
 const [a,z]=rows[i-1],[b,w]=rows[i]
 return z+(w-z)*(y-a)/(b-a)
}
export function liningAtlas(p,uv,indices,atlas,sample){
 const depth=new Float32Array(1024*512).fill(-1000)
 const pixels=new Float32Array(p.length/3*2)
 for(const arm of [0,1]){
  for(let i=0;i<p.length/3;i++){
   const x=p[3*i]*1000,y=p[3*i+1]*1000,z=p[3*i+2]*1000,left=x>0
   if(y<736||y>1300)continue
   pixels[2*i]=128+(arm?z-mid(left,y):Math.abs(x)-83)*5.7
   pixels[2*i+1]=1270-y
  }
  for(let i=0;i<indices.length;i+=3){
   const a=indices[i],b=indices[i+1],c=indices[i+2]
   if(p[3*a+1]<.75||p[3*a+1]>1.286)continue
   const left=p[3*a]>0
   if(arm&&Math.abs(p[3*a])<.106)continue
   const ax=pixels[2*a],ay=pixels[2*a+1],bx=pixels[2*b],by=pixels[2*b+1],cx=pixels[2*c],cy=pixels[2*c+1]
   const d=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
   if(Math.abs(d)<1e-8)continue
   const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(255,Math.max(ax,bx,cx))
   const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(511,Math.max(ay,by,cy))
   if(x0>x1)continue
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const l=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/d,r=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/d,k=1-l-r
    if(l< -1e-5||r< -1e-5||k< -1e-5)continue
    const j=1024*y+x+256*(2*Number(left)+arm),m=arm?0:2
    const z=(l*p[3*a+m]+r*p[3*b+m]+k*p[3*c+m])*(arm&&!left?-1:1)
    if(z<=depth[j])continue
    depth[j]=z
    const at=i=>l*uv[2*a+i]+r*uv[2*b+i]+k*uv[2*c+i]
    sample(at(0),at(1),3*(j+1024*512))
   }
  }
 }
}
