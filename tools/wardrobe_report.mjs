/** Verify complete catalog coverage and turn Blender's raw counts into a frame list. */
import {readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const jewelry=/\b(Chain|Bail|Bezel|Stone)\b/
const catalog=JSON.parse(readFileSync(new URL('../public/moves.json',import.meta.url)))

function summarize(name,rows,baseline){
  const checked={name,frames:rows.length,contactFrames:0,exposedFrames:0,jewelryFrames:0}
  const flags=[]
  for(const [frame,row] of rows.entries()){
    if(!row||typeof row!=='object'||Array.isArray(row))throw Error('Invalid frame in '+name)
    let any=false,exposed=false,metal=false
    for(const [pair,counts] of Object.entries(row)){
      const [total,seen]=baseline?[counts,0]:counts
      if(!Number.isInteger(total)||!Number.isInteger(seen)||seen<0||seen>total||total<1)
        throw Error('Invalid contact counts in '+name+' frame '+frame)
      any=true
      exposed||=seen>0
      metal||=jewelry.test(pair)
      if(seen||jewelry.test(pair))flags.push({name,frame,pair,total,seen})
    }
    checked.contactFrames+=Number(any)
    checked.exposedFrames+=Number(exposed)
    checked.jewelryFrames+=Number(metal)
  }
  return {checked,flags}
}

export function audit(directory,baseline=false){
  const actions=[],flagged=[]
  for(const {name,frames} of catalog){
    const rows=JSON.parse(readFileSync(join(directory,name+'.json')))
    if(!Array.isArray(rows)||rows.length!==frames)throw Error('Incomplete coverage for '+name)
    const {checked,flags}=summarize(name,rows,baseline)
    actions.push(checked)
    flagged.push(...flags)
  }
  const totals={actions:actions.length}
  for(const k of ['frames','contactFrames','exposedFrames','jewelryFrames'])
    totals[k]=actions.reduce((n,row)=>n+row[k],0)
  if(baseline){
    delete totals.exposedFrames
    for(const row of actions)delete row.exposedFrames
  }
  return {totals,actions,flagged}
}

function csv(rows,fields){
  return [fields.join(','),...rows.map(row=>fields.map(k=>JSON.stringify(row[k])).join(','))].join('\n')+'\n'
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const directory=process.argv[2]
  const result=audit(directory,process.argv.includes('--baseline'))
  console.log(result.totals)
  if(!process.argv.includes('--baseline')){
    writeFileSync(join(directory,'actions.csv'),csv(result.actions,Object.keys(result.actions[0])))
    writeFileSync(join(directory,'inspect.csv'),csv(result.flagged,['name','frame','pair','total','seen']))
  }
}
