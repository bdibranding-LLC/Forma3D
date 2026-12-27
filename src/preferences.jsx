import {createContext,useContext} from 'react'
import {preferenceDefaults} from './preferenceDefaults.js'
import {translator} from './locale.js'

export const Preferences=createContext(preferenceDefaults)
export function usePreferences(){
 return useContext(Preferences)
}

// The lookup for interface text in the chosen language: t('Save') gives
// 'Guardar' in Spanish. See src/locale.js.
export function useText(){
 return translator(useContext(Preferences).language)
}
