import {createContext,useContext} from 'react'
import {preferenceDefaults} from './preferenceDefaults.js'

export const Preferences=createContext(preferenceDefaults)
export function usePreferences(){
 return useContext(Preferences)
}
