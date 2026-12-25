import {skinMaps,portraitMapSize} from './skinMaps.js'
import {encodeSkinMaps} from './skinPNG.js'
import {zlibSync} from 'fflate'

self.onmessage=({data})=>{
 if(data.region){
  const {diffuse,normal,surface}=skinMaps(data.samples,portraitMapSize,{region:data.region})
  self.postMessage({diffuse,normal,surface},[diffuse.buffer,normal.buffer,surface.buffer])
  return
 }
 const maps=encodeSkinMaps(skinMaps(data,portraitMapSize,{rgb:true}),zlibSync)
 self.postMessage(maps,maps.map(map=>map.buffer))
}
