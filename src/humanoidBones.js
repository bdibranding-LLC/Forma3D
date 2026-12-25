const sides=['Left','Right']
export const unsupported='Use a rigged humanoid GLB with hips, arms, hands, legs and feet, or a local Forma3D body.'

// Match anatomical chains, including Mixamo, common Blender L/R suffixes and
// intermediary twist bones. Unrecognized joints keep their local bind pose.
const names=new Map([
 ['hips','Hips'],['pelvis','Hips'],['spine','Spine'],['chest','Chest'],
 ['spine2','Chest'],['spine02','Chest'],['neck','Neck'],['head','Head']
])
for(const side of sides){
 for(const [name,aliases] of Object.entries({
  Shoulder:['shoulder','clavicle'],UpperArm:['upperarm','arm'],LowerArm:['lowerarm','forearm'],
  Hand:['hand','wrist'],UpperLeg:['upperleg','upleg','thigh'],LowerLeg:['lowerleg','leg','shin','calf'],
  Foot:['foot','ankle'],Toes:['toes','toe','toebase','ball']
 })){
  for(const alias of aliases){
   names.set(side.toLowerCase()+alias,side+name)
   names.set(alias+side[0].toLowerCase(),side+name)
   names.set(side[0].toLowerCase()+alias,side+name)
  }
 }
}

export function humanoid(root){
 const bones={}
 root.traverse(bone=>{
  if(!bone.isBone)return
  const key=bone.name.toLowerCase().replace(/^.*[:|]/,'').replace(/[^a-z0-9]/g,'').replace(/^(mixamorig\d*|def|jbip)/,'')
  const name=names.get(key)
  if(!name)return
  if(bones[name])throw Error('Choose a GLB with a single humanoid skeleton.')
  bones[name]=bone
 })
 const chain=(...names)=>{
  for(let i=1;i<names.length;i++){
   const base=bones[names[i-1]],end=bones[names[i]]
   if(!base||!end||!base.getObjectById(end.id))throw Error(unsupported)
  }
 }
 for(const side of sides){
  chain('Hips',side+'UpperArm',side+'LowerArm',side+'Hand')
  chain('Hips',side+'UpperLeg',side+'LowerLeg',side+'Foot')
 }
 return bones
}
