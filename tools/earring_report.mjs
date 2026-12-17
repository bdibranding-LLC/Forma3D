/** Validate a complete Blender earring sweep before publishing either CSV. */
import {readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {earring,stylesFor} from '../src/piercings.js'

const catalog=JSON.parse(readFileSync(new URL('../public/moves.json',import.meta.url)))
const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)

function contract(fixture){
  if(!['dread','braids','stock'].includes(fixture))throw Error('Expected dread, braids or stock')
  const hair=fixture==='braids'?['167240','75a115','a10dca','079d74','ba1a35']:
    ['00e6e9','2b57e6','c8441b','1c3db7','2c4d94']
  const top=fixture==='stock'?['Brandon | petrol crew neck']:[
    'Chain','Bail','Bezel','Stone','Shirt','Fleece','Rib','Seams','Tape','Zipper_Track',
    'Zipper_Teeth','Zipper_Slider','Zipper_Pull','Welt','Hood','Zipper_Eyelet','Drawcord','Zipper_Tip'
  ]
  const ears=['lobe','helix'].flatMap(site=>{
    const styles=stylesFor(site).filter(earring)
    if(site==='lobe')styles.push('cross-8','cross-28','cross-xl')
    return styles.flatMap(style=>['L','R'].map(side=>[site,style,side].join('-')))
  })
  const groups={
    hair:hair.map(suffix=>'Hair-'+suffix),
    face:['Beard','Fibers','Eyebrows','Upper lashes','Lower lashes'],
    worn:[...top,'hash_CF7B2BF4.model','hash_CF7B2BF4.model.001','Buttons','Pants'],
    ears
  }
  // Every cross-group pair is queried once in this order. Alternate styles
  // sharing the same mount are never compared against one another.
  const witnesses=new Map()
  const ordered=Object.values(groups)
  for(const [i,left] of ordered.entries()){
    for(const right of ordered.slice(i+1)){
      for(const a of left)for(const b of right)witnesses.set(a+'/'+b,i===0?1:2)
    }
  }
  if(ears.length!==36||witnesses.size!==(fixture==='stock'?615:1397))
    throw Error('Update the earring sweep for the current style catalogue')
  return {groups,witnesses}
}

function readAction(dir,name){
  // JSON.parse silently replaces an earlier contact if the same key occurs
  // twice. Count member names in the source as well as the parsed records.
  const text=readFileSync(join(dir,name+'.json'),'utf8')
  let keys=0
  const report=JSON.parse(text,(_,value)=>{
    if(isRecord(value))keys+=Object.keys(value).length
    return value
  })
  for(const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g))if(token[1])keys--
  if(keys!==0)throw Error('Duplicate JSON key in '+name)
  return report
}

export function summarizeEarrings(dir,fixture){
  const {groups,witnesses}=contract(fixture)
  const rows=[],contacts=[]
  for(const {name,frames} of catalog){
    const data=readAction(dir,name)
    if(data?.mode!=='all'||data.fixture!==fixture||data.action!==name||data.pairs!==witnesses.size)
      throw Error('Wrong fixture, mode, action or pair count for '+name)
    if(!isRecord(data.surfaces)||Object.keys(data.surfaces).length!==4)
      throw Error('Incomplete surface groups for '+name)
    for(const [group,expected] of Object.entries(groups)){
      const labels=data.surfaces[group]
      if(!Array.isArray(labels)||labels.length!==expected.length||!expected.every(s=>labels.includes(s)))
        throw Error('Missing, duplicate or unexpected '+group+' surface in '+name)
    }
    if(!isRecord(data.frames)||Object.keys(data.frames).length!==frames)
      throw Error('Incomplete frame range for '+name)
    let flagged=0
    for(let frame=0;frame<frames;frame++){
      const row=data.frames[frame]
      if(!isRecord(row))throw Error('Missing or malformed frame '+name+' '+frame)
      const hits=Object.entries(row)
      if(hits.length)flagged++
      for(const [pair,hit] of hits){
        const count=witnesses.get(pair)
        if(!count||!Array.isArray(hit)||hit.length!==count||!hit.every(i=>Number.isSafeInteger(i)&&i>=0))
          throw Error('Invalid contact '+name+' '+frame+' '+pair)
        contacts.push([name,frame,pair,hit.join(' ')])
      }
    }
    rows.push([name,frames,data.pairs,frames*data.pairs,flagged])
  }
  const sum=i=>rows.reduce((n,row)=>n+row[i],0)
  const totals={fixture,actions:rows.length,frames:sum(1),pairsPerFrame:witnesses.size,
    checks:sum(3),contactFrames:sum(4),contacts:contacts.length}
  return {rows,contacts,totals}
}

function csv(header,rows){
  // Fields contain only validated catalogue labels and numeric indices.
  return [header,...rows.map(row=>row.join(','))].join('\n')+'\n'
}

export function writeEarringReport(dir,fixture){
  const {rows,contacts,totals}=summarizeEarrings(dir,fixture)
  writeFileSync(join(dir,'actions.csv'),csv('action,frames,pairsPerFrame,checks,contactFrames',rows))
  writeFileSync(join(dir,'contacts.csv'),csv('action,frame,surfaces,indices',contacts))
  return totals
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==4)throw Error('Usage: node tools/earring_report.mjs <dir> <dread|braids|stock>')
  const totals=writeEarringReport(resolve(process.argv[2]),process.argv[3])
  console.log(totals)
  if(totals.contacts)process.exitCode=1
}
