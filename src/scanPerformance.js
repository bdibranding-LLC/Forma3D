import {handSettings} from './slatePoses.js'
import {scanPeople} from './scanPortrait.js'

// Each track shares the same eight-second clock. Disabling a layer never
// changes the timing of the remaining layers or cuts in a Director sequence.
export const performanceSeconds=8
export const strideCycles=6
export const strideLength=name=>name==='Juniper'?780:730
export const walkDistance=name=>strideCycles*strideLength(name)/1000
export const scanDefaults=Object.freeze({body:'idle',expression:'natural',blink:true,breathe:true,mouth:'natural'})
export const scanMouths=['natural','talk','conversation','laugh','closed']
export const scanActions=['idle','walk','still']
export const scanExpressions=['natural','smile','attentive','concern','neutral']
// Mid-travel correction shared by generated, directed and captured blinks.
export const lidArc=close=>4*close*(1-close)

export function scanSettings(value){
 if(!value||!scanActions.includes(value.body)||!scanExpressions.includes(value.expression)||
    typeof value.blink!=='boolean'||typeof value.breathe!=='boolean')return null
 const {body,expression,blink,breathe,mouth}=value
 if(mouth!==undefined&&!scanMouths.includes(mouth))return null
 const hands=value.hands===undefined?{}:handSettings(value.hands)
 if(!hands)return null
 return {body,expression,blink,breathe,...(mouth===undefined?{}:{mouth}),...(Object.keys(hands).length?{hands}:{})}
}

export function scanName(file){
 if(file?.kind!=='Body'||file.type!=='glb'||file.videoMotion||file.rigSource)return
 return Object.keys(scanPeople).find(name=>file.name===scanPeople[name]+'.glb')
}

export function scanFile(project){
 return project?.files?.find(f=>f.enabled&&scanName(f))
}

export function scanLoop(file){
 return file?.walkCycle&&scanName(file)&&scanSettings(file.scanMotion)
}

// The first mouth-enabled Slate already included fingers. Earlier Juniper
// files have a wrist only, so use the explicit flag for those projects.
export function scanHasHands(file){
 return !!scanLoop(file)?.mouth&&(file.fingerRig===true||scanName(file)==='Slate')
}

export function loopSeconds(file){
 return scanLoop(file)||file?.armMotion?performanceSeconds:file.rigSource==='brandon'?3.3:1.1
}
