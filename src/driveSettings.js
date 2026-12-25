export function driveRecord(frames){
 const signed=(n,r)=>Number.isFinite(n)&&Math.abs(n)<=r
 if(!Array.isArray(frames)||frames.length<1||frames.length>10802)throw Error('Check recorded drive length.')
 return frames.map(({time,position,yaw,crouch,phase,pace,air},i)=>{
  if(!signed(time,600)||time<0||(i>0&&time<=frames[i-1].time)||!signed(yaw,180000)||
     !Array.isArray(position)||position.length!==3||!position.every(v=>signed(v,20000))||
     ![crouch,air].every(n=>signed(n,1)&&n>=0)||!signed(phase,5000)||!signed(pace,2)||pace<0)
   throw Error('Check recorded movement.')
  return {time,position,yaw,crouch,phase,pace,air}
 })
}
