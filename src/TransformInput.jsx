import React,{useState} from 'react'

// Intermediate values such as a minus sign or a blank field are local to
// the input. One committed value produces one model update and undo entry.
export default function TransformInput({value,change,min,max,display=value,...props}){
 const [draft,setDraft]=useState(null)
 function commit(){
  const number=Number(draft)
  const next=Math.max(min??-Infinity,Math.min(max??Infinity,number))
  if(draft!==null&&draft!==''&&Number.isFinite(number)&&next!==value)change(next)
  setDraft(null)
 }
 return <input type="number" {...props} value={draft??display} min={min} max={max}
  onChange={e=>setDraft(e.target.value)} onBlur={commit}
  onKeyDown={e=>{
   if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}
   if(e.key==='Escape'&&draft!==null){e.preventDefault();setDraft(null)}
  }}/>
}