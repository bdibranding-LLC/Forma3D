import {useText} from './preferences.jsx'
import React,{useSyncExternalStore} from 'react'
import {Star} from 'lucide-react'
import {createFavoriteStore} from './hairFavorites.js'

const store=createFavoriteStore(globalThis.window)
export const useFavorites=()=>useSyncExternalStore(store.subscribe,store.snapshot)

export default function HairFavorite({id,label,saved,compact=false}){
 const t=useText()
 const title=saved?t('Remove {name} from favorites',{name:label}):t('Add {name} to favorites and quick picks',{name:label})
 return <button type="button" className={'favoriteToggle'+(compact?' compact':'')} title={title}
  aria-label={t('Favorite {name}',{name:label})} aria-pressed={saved} onClick={()=>store.toggle(id)}>
  <Star aria-hidden="true" fill={saved?'currentColor':'none'}/>
  {!compact&&<span>{saved?t('Favorited'):t('Favorite')}</span>}
 </button>
}
