export const portraitPreviewSize=512,portraitMapSize=4096

// Explicit opt-in keeps the established Portrait mesh, maps and cuts
// unchanged when opening projects made before these controls were added.
export const filmDefaults=Object.freeze({
 definition:.6,asymmetry:.7,maturity:.25,freckles:.2,vascularity:.45,sweat:.1,
 strands:.65,flyaways:.3,lashes:.55,beard:'none'
})
export const filmBeards={none:['Clean shave'],stubble:['Stubble'],
 short:['Short beard'],moustache:['Moustache']}

export function filmRecord(value){
 const invalid='Check Portrait film detail settings.'
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error(invalid)
 const result={}
 for(const [key,defaultValue] of Object.entries(filmDefaults)){
  const n=Object.hasOwn(value,key)?value[key]:defaultValue
  if(key==='beard'){
   if(typeof n!=='string'||!Object.hasOwn(filmBeards,n))throw Error(invalid)
  }else if(!Number.isFinite(n)||n<(key==='asymmetry'?-1:0)||n>1)throw Error(invalid)
  result[key]=n
 }
 return result
}

// The original athlete is also the fallback for projects saved before presets.
export const bodyDefaults={
 detail:'detailed',
 height:1.78,build:1,shoulders:1,skin:'#af7455',shirt:'#28746f',pants:'#283243',
 head:'oval',hair:'crop',outfit:'tee',hairColor:'#251f20',eyes:'#4e3328'
}

export const bodyChoices={
 detail:{detailed:['Detailed'],game:['Game'],portrait:['Portrait']},
 head:{
  oval:['Oval'],square:['Square'],
  round:['Round'],tapered:['Tapered']
 },
 hair:{
  crop:['Close crop'],sweep:['Side sweep'],
  curls:['Curls'],bob:['Bob'],
  bun:['High bun'],bald:['Bald']
 },
 outfit:{
  tee:['Sport tee'],crew:['Sweatshirt'],
  jacket:['Track jacket'],utility:['Utility vest']
 }
}
