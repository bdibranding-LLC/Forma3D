import React,{useSyncExternalStore} from 'react'
import {Star} from 'lucide-react'
import {createFavoriteStore} from './hairFavorites.js'

const store=createFavoriteStore(globalThis.window)
export const useFavorites=()=>useSyncExternalStore(store.subscribe,store.snapshot)

export default function HairFavorite({id,label,saved,compact=false}){
 const title=saved?'Remove '+label+' from favorites':'Add '+label+' to favorites and quick picks'
 return <button type="button" className={'favoriteToggle'+(compact?' compact':'')} title={title}
  aria-label={'Favorite '+label} aria-pressed={saved} onClick={()=>store.toggle(id)}>
  <Star aria-hidden="true" fill={saved?'currentColor':'none'}/>
  {!compact&&<span>{saved?'Favorited':'Favorite'}</span>}
 </button>
}
