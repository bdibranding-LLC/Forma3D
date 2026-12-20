// Used by both the browser ZIP download and the local Blender job writer.
export function exportStem(name,{naming,prefix}={},date=new Date()){
 const stamp=date.toISOString().slice(0,19).replaceAll(':','')
 const custom=naming==='custom'
 const clean=String((custom?prefix:name)??'').normalize('NFC').replace(/[^\p{L}\p{N}\p{M}_-]+/gu,'_')
 const text=Array.from(clean).slice(0,50).join('')
 const label=text.replace(/^_+|_+$/g,'')||(custom?'Forma3D':'Character')
 return naming==='date'?stamp+'-'+label:label+'-'+stamp
}
