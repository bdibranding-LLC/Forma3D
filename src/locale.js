import {useLayoutEffect} from 'react'
import {languages,speak} from './languages.js'

export {languages,localNumber,translator,say} from './languages.js'

export function bindAppearance(root,media,{language,theme}){
 root.lang=Object.hasOwn(languages,language)?language:'en'
 speak(root.lang)
 const update=()=>{root.dataset.theme=theme==='light'||(theme==='system'&&media.matches)?'light':'dark'}
 update()
 if(theme!=='system')return
 media.addEventListener('change',update)
 return ()=>media.removeEventListener('change',update)
}

export function useAppearance({language,theme}){
 useLayoutEffect(()=>bindAppearance(document.documentElement,window.matchMedia('(prefers-color-scheme: light)'),{language,theme}),[language,theme])
}
