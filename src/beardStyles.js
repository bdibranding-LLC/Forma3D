export const beardStyles=[
 {id:'full',label:'Full beard'},
 {id:'short',label:'Short beard'},
 {id:'stubble',label:'Stubble'},
 {id:'goatee',label:'Goatee'},
 {id:'mustache',label:'Mustache'},
 {id:'shaved',label:'Clean shaven'}
]
export const beardFavoritesKey='forma.beardFavorites.v1'
export const isBeardStyle=id=>beardStyles.some(s=>s.id===id)
export function beardStyle(p){
 return isBeardStyle(p?.beard)?p.beard:'full'
}

// Switch the lips and oral lining together, independently of scalp hair.
// The original upper lip contains brown pigment and mustache relief.
// Remove both under a dyed groom and when the whiskers are switched off.
export function setBeardSurface(body,style,mustache=true,color=null){
 const bare=style==='shaved'||style==='stubble'||!mustache||!!color
 for(const name of ['Head','Mouth']){
  body.getObjectByName(name).visible=!bare
  body.getObjectByName('Bare'+name).visible=bare
 }
 for(const name of ['Beard','BeardUndercoat']){
  body.getObjectByName(name).visible=style==='full'
 }
 return body.getObjectByName(bare?'BareHead':'Head')
}

// export_beard_fibers.py appends the lip guides after the cheek and chin.
// Full also contains a final batch of 880 guides for the mouth corners.
const whiskers={full:1550+880,short:1550,goatee:1550,stubble:680}
export function beardGuideCount(style,total,mustache){
 return total-(mustache?0:whiskers[style]??0)
}
export function beardPicks(keys){
 const favorites=[...new Set(keys)].map(id=>beardStyles.find(s=>s.id===id)).filter(Boolean)
 return [...favorites,...beardStyles.filter(s=>!favorites.includes(s))]
}
