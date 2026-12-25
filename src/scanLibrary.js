import {editorHeaders} from './editorSession.js'

// The build fingerprints local artwork. Node export workers read the same
// vetted set from disk, independent of project-supplied paths.
const scans=import.meta.env?import.meta.glob('./scans/{fabric_leather_02,fabric_pattern_07,forest_floor,rusty_metal_02,wood_table_001}_{diff,nor_gl,rough,ao}_2k.jpg',{query:'?url',import:'default',eager:true}):{}
export const stock=[
 ['soil','Forest floor','forest_floor',2.1],
 ['leather','Aged leather','fabric_leather_02',.5],
 ['wood','Timber boards','wood_table_001',1.5],
 ['cloth','Woven fabric','fabric_pattern_07',.4],
 ['metal','Rusty metal','rusty_metal_02',1]
].map(([kind,name,id,scale])=>({kind,name,id,scale}))
const suffix={color:'diff',normal:'nor_gl',roughness:'rough',ao:'ao'}
export async function scanBytes(kind,map){
 const tile=stock.find(t=>t.kind===kind)
 if(!tile||!Object.hasOwn(suffix,map))throw Error('Unknown material')
 const path='./scans/'+tile.id+'_'+suffix[map]+'_2k.jpg'
 if(!import.meta.env){
  const fs='node:fs/promises'
  return (await import(/* @vite-ignore */fs)).readFile(new URL(/* @vite-ignore */path,import.meta.url))
 }
 const r=await fetch(scans[path],{headers:editorHeaders(),mode:'same-origin',redirect:'error'})
 if(!r.ok)throw Error('Cannot load '+tile.name+'. Reopen the local editor.')
 return new Uint8Array(await r.arrayBuffer())
}
export const scanKind=name=>name==='Meadow'?'soil':['Oak planks','Oak beams','Door leaf'].includes(name)?'wood':null
