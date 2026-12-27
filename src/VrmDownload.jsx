import React,{useState} from 'react'
import {Download,LoaderCircle} from 'lucide-react'
import {asset,download} from './storage.js'

const remembered=()=>{try{return localStorage.getItem('forma3d-author')||''}catch{return ''}}

// Saves a rigged body as a VRM 1.0 avatar. The format requires an author.
export default function VrmDownload({file,name,disabled,s}){
 const [author,sign]=useState(remembered),[busy,work]=useState(false),[error,warn]=useState('')
 async function save(){
  if(busy)return
  work(true);warn('')
  try{
   const reply=await fetch(asset(file),{mode:'same-origin',redirect:'error'})
   if(!reply.ok)throw Error('The body file is missing.')
   const {glbToVRM}=await import('./vrm.js')
   const title=String(name||'Avatar').replace(/[\\/:*?"<>|]+/g,' ').trim().slice(0,80)||'Avatar'
   const bytes=glbToVRM(new Uint8Array(await reply.arrayBuffer()),{name:title,author})
   try{localStorage.setItem('forma3d-author',author.trim())}catch{}
   download(new Blob([bytes],{type:'model/gltf-binary'}),title+'.vrm')
  }catch(e){warn(s(e.message))}finally{work(false)}
 }
 return <>
  <label className="field">{s('Author (required in a VRM file)')}
   <input value={author} maxLength={80} disabled={busy||disabled} onChange={e=>sign(e.target.value)}/>
  </label>
  <button className="outline full" onClick={save} disabled={busy||disabled||!author.trim()}>{busy?<LoaderCircle className="spin"/>:<Download/>}{s('Download VRM')}</button>
  <small>{s('VRM 1.0 holds the body and its skeleton as an avatar, resting with arms out. Movement is left out.')}</small>
  {error&&<small className="warning" role="alert">{error}</small>}
 </>
}
