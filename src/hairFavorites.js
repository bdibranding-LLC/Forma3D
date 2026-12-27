import {hairValue} from './hair.js'
import {hairStyles} from './model.js'

export const favoritesKey='forma.hairFavorites.v1'
const validKey=key=>typeof key==='string'&&(/^[a-f0-9]{16}$/.test(key)||hairStyles.some(([id])=>key==='preset:'+id))

// One store for the inspector and the modal. A blocked storage area shouldn't
// prevent the user from keeping quick picks while this page is open.
export function createFavoriteStore(browser,storageKey=favoritesKey,accepts=validKey){
 function readKeys(){
  try{
   const keys=JSON.parse(browser.localStorage.getItem(storageKey))
   return Array.isArray(keys)?[...new Set(keys.filter(accepts))]:[]
  }catch{return []}
 }
 let state={keys:readKeys(),temporary:false}
 const listeners=new Set()
 function publish(keys,temporary=false){
  state={keys,temporary}
  listeners.forEach(notify=>notify())
 }
 function refresh(event){
  if(event&&event.key!==storageKey&&event.key!==null)return
  if(state.temporary)return
  const keys=readKeys()
  if(keys.length!==state.keys.length||keys.some((k,i)=>k!==state.keys[i]))publish(keys)
 }
 return {
  snapshot:()=>state,
  subscribe(notify){
   listeners.add(notify)
   if(listeners.size===1){browser.addEventListener('storage',refresh);refresh()}
   return ()=>{
    listeners.delete(notify)
    if(!listeners.size)browser.removeEventListener('storage',refresh)
   }
  },
  toggle(key){
   if(!accepts(key))return
   const previous=state.temporary?state.keys:readKeys()
   const keys=previous.includes(key)?previous.filter(k=>k!==key):[key,...previous]
   try{browser.localStorage.setItem(storageKey,JSON.stringify(keys))}
   catch{publish(keys,true);return}
   publish(keys)
  }
 }
}

// Catalog roots identify the same groom on Brandon (numeric slots included)
// and on imported heads. Only Brandon has the extra studio presets.
export function quickPicks(library,source,keys){
 const presets=source==='brandon'?hairStyles.map(([hair,label])=>{
  const entry=library.find(s=>s.id===hair)
  return {hair,label,preset:true,key:entry?.root||'preset:'+hair,style:entry}
 }):[]
 const byKey=new Map(library.map(s=>[s.root,{key:s.root,hair:hairValue(s,source),label:s.label,style:s}]))
 for(const preset of presets)byKey.set(preset.key,preset)
 const favorites=keys.map(k=>byKey.get(k)).filter(Boolean)
 return {favorites,defaults:presets.filter(s=>!keys.includes(s.key))}
}
