/** Reproduce the three motion checks without opening a saved character. */
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {newPiercing,centered,stylesFor,earring} from '../src/piercings.js'
import {sculptFor} from '../src/sculpt.js'
import {necklaceDefaults} from '../src/wardrobe.js'

const [directory,top,pants,shoes,mode]=process.argv.slice(2)
if(mode&&mode!=='--earrings')throw Error('Unknown fixture')
if(!directory||![top,pants,shoes].every(p=>p&&existsSync(p)&&/\.glb$/i.test(p)))
 throw Error('Supply a fresh output folder and the fitted zip top, trousers and shoe GLBs in that order.')
const folder=resolve(directory)
if(existsSync(folder))throw Error('Choose a fresh output folder.')
const sculpt=sculptFor({source:'brandon',sculpt:{
 lipWidth:100,upperLip:16,noseWidth:-1,craniumWidth:65,earSize:-51,jawWidth:73,
 jawAngle:75,jawDepth:-1,chinWidth:49,chinHeight:-71,chinDepth:34,neckWidth:-80,
 cheekHeight:-2,cheekFullness:6,browDensity:72,lashDensity:65,mustacheThickness:0
}})
const styles={lobe:'stud',helix:'hoop',brow:'barbell',nostril:'stud',lip:'hoop',septum:'hoop',navel:'barbell'}
const piercings=mode==='--earrings'?earrings():Object.entries(styles).map(([site,style])=>({
 ...newPiercing(site,style),side:centered(site)?'center':'both',stone:'#0a8787'
}))
function earrings(){
 // The alternatives share landmarks. Test each against the environment,
 // never against a different design occupying the very same hole.
 const group=['lobe','helix'].flatMap(site=>stylesFor(site).filter(earring).map(style=>({
  ...newPiercing(site,style),side:'both',id:site+'-'+style,stone:'#f7f9ff'
 })))
 for(const [suffix,size,drop] of [['8',16,8],['28',16,28],['xl',24,28]])
  group.push({...newPiercing('lobe','cross'),side:'both',size,drop,id:'lobe-cross-'+suffix})
 return group
}
const part=(file,name,fit)=>({file:resolve(file),name,position:[0,0,0],rotation:[0,0,0],scale:1,...fit})
mkdirSync(folder,{recursive:true})
for(const id of ['dread','braids','stock']){
 const parts=[part(shoes,'Untsssho00215ed.glb',{fitFeet:true}),part(pants,'Pants - Brandon.glb',{fitBody:'trousers'})]
 if(id!=='stock')parts.push(part(top,'Zip jacket and shirt - Brandon.glb',{fitBody:'top'}))
 const job={
  source:'brandon',move:1,shirt:'#21505a',sculpt,parts,relaxedLips:false,matchedLips:false,
  beard:'full',mustache:true,hairColor:null,beardColor:null,
  hair:id==='braids'?'dd6c6f3a01eeb4f6':'0c24d4d891bb88bc',
  hairline:id==='braids'?{height:3,left:15,right:15,peak:0}:{height:15,left:13,right:13,peak:0},
  piercings,necklace:id==='stock'?undefined:necklaceDefaults,output:join(folder,id+'.blend')
 }
 writeFileSync(join(folder,id+'.json'),JSON.stringify(job,null,2),{flag:'wx'})
}
