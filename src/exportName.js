const two=n=>String(n).padStart(2,'0')

// Browser downloads, Blender jobs and game handoffs share the same
// local wall-clock stamp. Keep the sortable format used by importers.
export function exportStem(name,{naming,prefix}={},date=new Date()){
 const day=[String(date.getFullYear()).padStart(4,'0'),two(date.getMonth()+1),two(date.getDate())].join('-')
 const time=[date.getHours(),date.getMinutes(),date.getSeconds()].map(two).join('')
 const stamp=day+'T'+time
 const custom=naming==='custom'
 const clean=String((custom?prefix:name)??'').normalize('NFC').replace(/[^\p{L}\p{N}\p{M}_-]+/gu,'_')
 const text=Array.from(clean).slice(0,50).join('')
 const label=text.replace(/^_+|_+$/g,'')||(custom?'Forma3D':'Character')
 return naming==='date'?stamp+'-'+label:label+'-'+stamp
}
