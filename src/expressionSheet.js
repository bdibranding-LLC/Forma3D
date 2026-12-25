export const expressions={neutral:['Neutral','Neutra'],smile:['Smile','Sonrisa'],focus:['Focus','Concentración'],
 surprise:['Surprise','Sorpresa'],concern:['Concern','Preocupación'],puff:['Puff cheeks','Inflar mejillas'],blink:['Blink','Parpadeo']}
export const tileSize=600

export function sheetPoses(selection,intensity){
 const strength=Math.min(100,Math.max(0,Math.round(intensity)))
 return Object.keys(expressions).filter(key=>key==='neutral'||selection.includes(key))
  .map(key=>({key,percent:key==='neutral'?0:strength}))
}

// One full-resolution tile per expression, scoped to the open sheet. A
// deselected expression can return in a new canvas without a WebGL readback.
export function captureTiles(cache,poses,frames,settings,angle,capture){
 const pending=[]
 for(const pose of poses){
  const {key,percent}=pose,entry=cache.get(key),canvas=frames[key]
  if(!entry||entry.settings!==settings||entry.angle!==angle||entry.percent!==percent){
   // A failed capture may have cleared part of this canvas already.
   cache.delete(key)
   pending.push(pose)
  }else if(entry.canvas!==canvas){
   canvas.width=canvas.height=tileSize
   canvas.getContext('2d').drawImage(entry.canvas,0,0)
   entry.canvas=canvas
  }
 }
 if(!pending.length)return
 capture(pending)
 for(const {key,percent} of pending)cache.set(key,{settings,angle,percent,canvas:frames[key]})
}

// Each draw and copy must finish in the same task, before WebGL clears
// the drawing buffer. Always put back the pose and camera, even on failure.
export function capturePoses(poses,render,copy,restore){
 try{
  for(const {key,percent} of poses){
   render(key,percent/100)
   copy(key)
  }
 }finally{restore()}
}

export function sheetLayout(count){
 const columns=count<=2?count:count===4?2:count===7?4:3
 const rows=Math.ceil(count/columns),gap=18,label=68
 return {width:columns*(tileSize+gap)+gap,height:rows*(tileSize+gap+label)+gap,
  cell:i=>({x:gap+(i%columns)*(tileSize+gap),y:gap+Math.floor(i/columns)*(tileSize+gap+label)})}
}

export function paintSheet(canvas,frames,poses,s){
 const {width,height,cell}=sheetLayout(poses.length)
 canvas.width=width
 canvas.height=height
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#171820'
 ctx.fillRect(0,0,width,height)
 ctx.textBaseline='middle'
 for(const [i,{key,percent}] of poses.entries()){
  const {x,y}=cell(i)
  ctx.drawImage(frames[key],x,y,tileSize,tileSize)
  ctx.textAlign='left'
  ctx.font='600 29px system-ui'
  ctx.fillStyle='#f3f4fb'
  ctx.fillText(s(...expressions[key]),x+12,y+tileSize+37)
  ctx.textAlign='right'
  ctx.font='500 26px system-ui'
  ctx.fillStyle='#c4c8dc'
  ctx.fillText(percent+'%',x+tileSize-12,y+tileSize+37)
 }
}
