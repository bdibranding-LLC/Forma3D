// Pinned assets are installed with Forma, outside project uploads and autosaves.
export const templateRevision='brandon-v48-meshy-restore-1'
export const referencePath='/reference/meshy-original.glb'
export const originalHash='ec47c702bfd255821aae795c245eb6351d5782237831566a60b3bd52a2a4584e'
const previews={
  a:'b9fa573849ce9543ecab78745a654890018f1b78eac100cfdab257a7481964a2',
  t:'874ee98010d89de29b0a46db1b78248a31a2993d829bcb661232c71bb558f7bd',
  relaxed:'df227a65a95f0e2909f793d7263083c9f81e46b443a2b4b07a51fae24f9cb82e'
}
const relaxedPreviews={
  a:'960d807270aaa8a4fd140614d6cbb4c4e30ddd08847dd3962cb7f7dc806ed4ee',
  t:'fcbda3da4a5c1632be8be94e3d61b0661eda85d678c1645e67f37077e520f9db',
  relaxed:'01592f8898c9caa4ef98750112d3b04e5424d19fdd78e17e163fd499dc5eba72'
}
const matchedPreviews={
  a:'540e4113c34d30db3b172261f8eef96130053eb75300938a7d607936b384cdf7',
  t:'c2fb382b67f6bc3a334cdc18764e7295638f47d9ddd3f27f0557a64cab7c869f',
  relaxed:'ae4890e314e7d97abdbd712b0f6e68def1a6de5a37120d1bfc2f79cb77337929'
}
export function supported(project){
  return project.source!=='brandon'||!project.headRevision||project.headRevision===templateRevision
}
export function pinHead(project){
  if(project.source!=='brandon')return project
  if(project.headRevision)return project.relaxedLips===undefined?{...project,relaxedLips:false,matchedLips:false}:project
  const relaxedLips=project.relaxedLips??true
  return {...project,headRevision:templateRevision,relaxedLips,matchedLips:relaxedLips&&(project.matchedLips??true)}
}
export function snapshotHead(p){
  return p.source!=='brandon'?p:pinHead({...p,relaxedLips:p.relaxedLips===true,matchedLips:p.relaxedLips===true&&p.matchedLips===true})
}
export async function verifyHead(bytes,pose,relaxedLips=false,matched=false){
  const hash=pose==='original'?originalHash:(matched?matchedPreviews:relaxedLips?relaxedPreviews:previews)[pose]
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  const actual=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
  if(!hash||actual!==hash)throw Error('The protected head file has changed. Restore the verified Forma assets before continuing.')
}
