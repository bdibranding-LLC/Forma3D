import {activeScope,assetURL,hasGlbMetadata} from './workspaceSession.js'

// Classify whole clips. Dropping just the incompatible channels can leave a
// prop moving with an incorrect pose or timing.
export function propClips(doc){
 if(!doc?.animations?.length)return []
 const visible=new Set(doc.scenes?.[doc.scene??0]?.nodes??[]),parents=new Map()
 const moving=new Set(),skinned=new Set((doc.skins??[]).flatMap(s=>s.joints??[]))
 for(const i of visible){
  for(const child of doc.nodes?.[i]?.children??[]){
   visible.add(child)
   parents.set(child,i)
  }
 }
 for(const i of visible){
  const node=doc.nodes?.[i]
  if(!doc.meshes?.[node?.mesh]?.primitives?.some(p=>p.mode==null||p.mode===4||p.mode===5||p.mode===6))continue
  const group=node.skin==null?moving:skinned
  for(let index=i;index!=null&&!group.has(index);index=parents.get(index))group.add(index)
 }
 return doc.animations.map((clip,index)=>{
  const name=typeof clip.name==='string'&&clip.name.trim()||'Clip '+(index+1)
  const supported=!!clip.channels?.length&&clip.channels.every(({target,sampler})=>{
   if(!moving.has(target?.node)||skinned.has(target.node)||!['translation','rotation','scale'].includes(target.path))return false
   const source=clip.samplers?.[sampler]
   const input=doc.accessors?.[source?.input],output=doc.accessors?.[source?.output]
   return input?.type==='SCALAR'&&input.count>0&&output?.type===(target.path==='rotation'?'VEC4':'VEC3')&&
    ['LINEAR','STEP','CUBICSPLINE'].includes(source.interpolation??'LINEAR')&&
    output.count===input.count*(source.interpolation==='CUBICSPLINE'?3:1)
  })
  return {name,index,supported}
 })
}

// Older launchers can still provide just the metadata in two byte ranges.
export async function readPropClips(file,signal){
 const url=assetURL(file.key)
 if(hasGlbMetadata){
  const response=await fetch(url+'&part=json',{signal,mode:'same-origin',redirect:'error'})
  if(!response.ok)throw Error(file.name)
  return propClips(await response.json())
 }
 async function range(start,end){
  const response=await fetch(url,{signal,headers:{Range:'bytes='+start+'-'+end},mode:'same-origin',redirect:'error'})
  if(!response.ok)throw Error(file.name)
  const bytes=await response.arrayBuffer()
  return response.status===206?bytes:bytes.slice(start,end+1)
 }
 const header=new DataView(await range(0,19))
 const length=header.getUint32(12,true)
 if(header.getUint32(0,true)!==0x46546c67||header.getUint32(16,true)!==0x4e4f534a||
    length>header.getUint32(8,true)-20)throw Error(file.name)
 const bytes=await range(20,19+length)
 return propClips(JSON.parse(new TextDecoder().decode(bytes)))
}

// Bound disk concurrency, but keep the report in the user's part order.
export async function scanPropClips(files,signal){
 const results=[],scope=activeScope
 function check(){
  signal.throwIfAborted()
  if(scope!==activeScope)throw new DOMException('Workspace changed','AbortError')
 }
 let next=0
 async function scan(){
  while(next<files.length){
   check()
   const index=next++
   try{results[index]=await readPropClips(files[index],signal)}
   catch{check();results[index]=null}
  }
 }
 await Promise.all(Array.from({length:Math.min(files.length,4)},scan))
 check()
 const supported=[],skipped=[],failed=[]
 for(const [i,clips] of results.entries()){
  if(!clips){failed.push(files[i].name);continue}
  for(const clip of clips){
   const list=clip.supported?supported:skipped
   list.push(files[i].name+' · '+clip.name)
  }
 }
 return {supported,skipped,failed}
}
