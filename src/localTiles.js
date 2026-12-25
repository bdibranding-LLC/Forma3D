// Binary transport for one user-selected material. No file paths or URLs.
import {validTile,pbrKinds} from './pbrLibrary.js'
export const maxTileBytes=2048**2*8+1024
const channels={color:3,normal:3,roughness:1,ao:1}
const label=name=>typeof name==='string'&&name.trim()&&name.length<=80&&!/[\\/\x00-\x1F]/.test(name)
function verify(ok){
 if(!ok)throw Error('Use a named square material up to 2048 pixels with valid tile dimensions.')
}
export function encodeTile(tile){
 verify(label(tile?.name)&&tile.size<=2048&&validTile(tile))
 const {name,kind,scale,size}=tile
 const maps=Object.keys(channels).filter(k=>tile[k]!=null)
 const head=new TextEncoder().encode(JSON.stringify({version:1,name,kind,scale,size,maps}))
 verify(head.length<=1020)
 const bytes=new Uint8Array(4+head.length+maps.reduce((sum,key)=>sum+tile[key].length,0))
 new DataView(bytes.buffer).setUint32(0,head.length,true)
 bytes.set(head,4)
 let offset=4+head.length
 for(const key of maps){bytes.set(tile[key],offset);offset+=tile[key].length}
 return bytes
}
export function decodeTile(bytes){
 verify(bytes instanceof Uint8Array&&bytes.length>4&&bytes.length<=maxTileBytes)
 const end=4+new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true)
 verify(end<=1024&&end<bytes.length)
 const {version,name,kind,scale,size,maps}=JSON.parse(new TextDecoder().decode(bytes.subarray(4,end)))
 verify(version===1&&label(name)&&pbrKinds.includes(kind)&&Number.isInteger(size)&&size>0&&size<=2048)
 verify(Array.isArray(maps)&&maps.includes('color')&&maps.length<=4&&new Set(maps).size===maps.length)
 const tile={name,kind,scale,size}
 let start=end
 for(const key of maps){
  verify(typeof key==='string'&&Object.hasOwn(channels,key))
  const count=size*size*channels[key]
  tile[key]=bytes.subarray(start,start+count)
  start+=count
 }
 verify(start===bytes.length&&validTile(tile))
 return tile
}
