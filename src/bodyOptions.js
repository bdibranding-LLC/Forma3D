// The original athlete is also the fallback for projects saved before presets.
export const bodyDefaults={
 detail:'detailed',
 height:1.78,build:1,shoulders:1,skin:'#af7455',shirt:'#28746f',pants:'#283243',
 head:'oval',hair:'crop',outfit:'tee',hairColor:'#251f20',eyes:'#4e3328'
}

export const bodyChoices={
 detail:{detailed:['Detailed','Detallado'],game:['Game','Juego']},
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
