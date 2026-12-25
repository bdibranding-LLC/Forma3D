import {lipAperture} from './mouthMotion.js'

const both=(key,left,right=left)=>({[key+'Left']:left,[key+'Right']:right})
const poses={
 neutral:{},
 smile:{...both('mouthSmile',.85,.78),...both('cheekSquint',.64,.62),
  ...both('eyeSquint',.22),...both('mouthDimple',.15,.1),...both('mouthUpperUp',.42,.4),jawOpen:.24},
 focus:{...both('browDown',.83,.75),...both('eyeSquint',.46,.42),...both('mouthPress',.45,.42)},
 surprise:{browInnerUp:.83,...both('browOuterUp',.7),...both('eyeWide',.75),jawOpen:.43,mouthFunnel:.45},
 concern:{browInnerUp:.82,...both('mouthFrown',.6,.67),mouthShrugLower:.56,...both('browDown',.19)},
 puff:{cheekPuff:.92,mouthPucker:.42,mouthShrugUpper:.12,...both('mouthPress',.5),jawForward:.18},
 blink:both('eyeBlink',1)
}

export function portraitWeights(expression,strength=1){
 const weights={}
 for(const [name,value] of Object.entries(poses[expression]??{})){
  weights[name]=value*Math.min(1,Math.max(0,strength))
 }
 weights.lipAperture=lipAperture(weights)
 return weights
}

export function applyExpression(meshes,expression,strength){
 applyExpressionWeights(meshes,portraitWeights(expression,strength))
}

export function applyExpressionWeights(meshes,weights){
 for(const mesh of meshes){
  for(const [name,index] of Object.entries(mesh.morphTargetDictionary)){
   mesh.morphTargetInfluences[index]=weights[name]??0
  }
 }
}
