import {beardStyle} from './beardStyles.js'
import {parseHairColor} from './hairColor.js'

// A missing flag preserves the original combined styles in old projects.
export function hasMustache(project){
 const style=beardStyle(project)
 return style==='mustache'||(style!=='shaved'&&project?.mustache!==false)
}
export function pickBeard(project,id){
 if(id==='mustache')return {beard:id,mustache:true}
 // Shaving temporarily shouldn't change the preference for the next beard.
 return {beard:id}
}
export function toggleMustache(project,enabled){
 const style=beardStyle(project)
 if(style==='mustache'||style==='shaved')return {beard:enabled?'mustache':'shaved',mustache:enabled}
 return {mustache:enabled}
}
export function facialHairColor(project){
 return parseHairColor(project?.beardColor==='hair'?project.hairColor:project?.beardColor)
}
export function facialHairSettings(project){
 if(project.source!=='brandon')return {}
 return {mustache:hasMustache(project),beardColor:beardStyle(project)==='shaved'?null:facialHairColor(project)}
}
