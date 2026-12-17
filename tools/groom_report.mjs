/** Validate Blender whole-frame coverage before counting clean actions. */
import {readFileSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const catalog=JSON.parse(readFileSync(new URL('../public/moves.json',import.meta.url)))

export function summarizeGroom(dir,expected){
 const rows=[],contacts=[]
 for(const {name,frames} of catalog){
  const data=JSON.parse(readFileSync(join(dir,name+'.json')))
  const samples=data.frames
  if(data.mode!=='all'||data.pairs!==expected||!samples||Object.keys(samples).length!==frames)
   throw Error('Incomplete test fixture or frame range for '+name)
  let flagged=0
  for(let frame=0;frame<frames;frame++){
   const row=samples[frame]
   if(!row||typeof row!=='object'||Array.isArray(row))throw Error('Missing frame '+name+' '+frame)
   flagged+=Number(Object.keys(row).length>0)
   for(const [pair,hit] of Object.entries(row)){
    if(!Array.isArray(hit)||![1,2].includes(hit.length)||!hit.every(i=>Number.isInteger(i)&&i>=0))
     throw Error('Bad contact entry for '+name+' '+frame)
    contacts.push([name,frame,pair,hit.join(' ')])
   }
  }
  rows.push([name,frames,expected,frames*expected,flagged])
 }
 return {rows,contacts}
}

function csv(header,rows){
 return [header,...rows.map(cols=>cols.join(','))].join('\n')+'\n'
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=resolve(process.argv[2]), expected=Number(process.argv[3])
 if(![321,695].includes(expected))throw Error('Expected 321 pairs for the original shirt or 695 for the zip outfit')
 const {rows,contacts}=summarizeGroom(dir,expected)
 writeFileSync(join(dir,'actions.csv'),csv('action,frames,pairsPerFrame,checks,contactFrames',rows))
 writeFileSync(join(dir,'contacts.csv'),csv('action,frame,surfaces,indices',contacts))
 const sum=i=>rows.reduce((total,row)=>total+row[i],0)
 console.log({actions:rows.length,frames:sum(1),checks:sum(3),contactFrames:sum(4),contacts:contacts.length})
 if(contacts.length)process.exitCode=1
}
