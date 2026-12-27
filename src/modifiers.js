// A modifier stack is an ordered list of editable steps kept with an object.
// The source model is never changed: the steps are worked out again each
// time, and the result is a set of copies of the model, each with its own
// stretch and offset along the model's own axes. Shared with the server.

export const modifierTypes=['stretch','mirror','pattern','align']
export const maxModifiers=8
export const maxCopies=128
const axes=['x','y','z']
const sides=['min','center','max']
const planes=['origin',...sides]

export const newModifier=type=>({
 stretch:{type,size:[1,1,1]},
 mirror:{type,axis:'x',at:'min',keep:true},
 pattern:{type,axis:'x',count:3,gap:0},
 align:{type,y:'min'},
}[type])

const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max
const only=(step,keys)=>Object.keys(step).every(k=>k==='type'||k==='off'||keys.includes(k))
function validStep(step){
 if(!step||typeof step!=='object'||Array.isArray(step))return false
 if(step.off!==undefined&&step.off!==true)return false
 if(step.type==='stretch')return only(step,['size'])&&Array.isArray(step.size)&&step.size.length===3&&step.size.every(n=>finite(n,.01,100))
 if(step.type==='mirror')return only(step,['axis','at','keep'])&&axes.includes(step.axis)&&planes.includes(step.at)&&typeof step.keep==='boolean'
 if(step.type==='pattern')return only(step,['axis','count','gap'])&&axes.includes(step.axis)&&Number.isInteger(step.count)&&
  step.count>=2&&step.count<=32&&finite(step.gap,-10000,10000)
 if(step.type==='align')return only(step,axes)&&axes.some(a=>step[a]!==undefined)&&axes.every(a=>step[a]===undefined||sides.includes(step[a]))
 return false
}

// How many copies of the model the active steps produce.
export function copyCount(stack){
 let count=1
 for(const step of stack)if(!step.off){
  if(step.type==='mirror'&&step.keep)count*=2
  if(step.type==='pattern')count*=step.count
 }
 return count
}

export function validModifiers(stack){
 return Array.isArray(stack)&&stack.length>0&&stack.length<=maxModifiers&&stack.every(validStep)&&copyCount(stack)<=maxCopies
}

// The space the copies take up, from the model's own bounds.
export function copyBounds(copies,box){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
 for(const {scale,offset} of copies)for(let i=0;i<3;i++){
  const a=box.min[i]*scale[i]+offset[i],b=box.max[i]*scale[i]+offset[i]
  min[i]=Math.min(min[i],a,b)
  max[i]=Math.max(max[i],a,b)
 }
 return {min,max}
}

// box is {min:[x,y,z],max:[x,y,z]} of the untouched model. Each copy is drawn
// as: point * scale + offset. A negative scale is a mirrored copy.
export function modifierCopies(stack,box){
 let copies=[{scale:[1,1,1],offset:[0,0,0]}]
 for(const step of stack??[]){
  if(step.off)continue
  const i=axes.indexOf(step.axis)
  if(step.type==='stretch')
   copies=copies.map(({scale,offset})=>({scale:scale.map((n,k)=>n*step.size[k]),offset:offset.map((n,k)=>n*step.size[k])}))
  else if(step.type==='mirror'){
   const {min,max}=copyBounds(copies,box)
   const plane=step.at==='origin'?0:step.at==='min'?min[i]:step.at==='max'?max[i]:(min[i]+max[i])/2
   const mirrored=copies.map(({scale,offset})=>({scale:scale.map((n,k)=>k===i?-n:n),offset:offset.map((n,k)=>k===i?2*plane-n:n)}))
   copies=step.keep?[...copies,...mirrored]:mirrored
  }else if(step.type==='pattern'){
   const {min,max}=copyBounds(copies,box),distance=max[i]-min[i]+step.gap
   copies=Array.from({length:step.count},(_,n)=>copies.map(({scale,offset})=>({scale,offset:offset.map((v,k)=>k===i?v+n*distance:v)}))).flat()
  }else if(step.type==='align'){
   const {min,max}=copyBounds(copies,box)
   const move=axes.map((a,k)=>step[a]==='min'?-min[k]:step[a]==='max'?-max[k]:step[a]==='center'?-(min[k]+max[k])/2:0)
   copies=copies.map(({scale,offset})=>({scale,offset:offset.map((n,k)=>n+move[k])}))
  }
 }
 return copies
}

// A stack is "plain" when it leaves a single, unchanged model.
export const plainCopies=copies=>copies.length===1&&copies[0].scale.every(n=>n===1)&&copies[0].offset.every(n=>n===0)
