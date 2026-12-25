export const portraitPreviewSize=512,portraitMapSize=4096

// Explicit opt-in keeps the established Portrait mesh, maps and cuts
// unchanged when opening projects made before these controls were added.
export const filmDefaults=Object.freeze({
 definition:.6,asymmetry:.7,maturity:.25,freckles:.2,vascularity:.45,sweat:.1,
 strands:.65,flyaways:.3,lashes:.55,beard:'none'
})
export const filmBeards={none:['Clean shave','Afeitado'],stubble:['Stubble','Barba de un día'],
 short:['Short beard','Barba corta'],moustache:['Moustache','Bigote']}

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
 detail:{detailed:['Detailed','Detallado'],game:['Game','Juego'],portrait:['Portrait','Retrato']},
 head:{
  oval:['Oval','Ovalado'],square:['Square','Cuadrado'],
  round:['Round','Redondo'],tapered:['Tapered','Afinado']
 },
 hair:{
  crop:['Close crop','Corto'],sweep:['Side sweep','De lado'],
  curls:['Curls','Rizos'],bob:['Bob','Media melena'],
  bun:['High bun','Moño alto'],bald:['Bald','Sin pelo']
 },
 outfit:{
  tee:['Sport tee','Camiseta'],crew:['Sweatshirt','Sudadera'],
  jacket:['Track jacket','Chaqueta'],utility:['Utility vest','Chaleco']
 }
}
