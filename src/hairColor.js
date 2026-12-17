export const hairPalette=[
 ['Jet black','#19171a'],['Espresso','#39251f'],['Chestnut','#754431'],
 ['Copper','#b4552b'],['Honey blond','#d49b51'],['Platinum','#ebd8ae'],
 ['Silver','#acb2bb'],['Snow','#f4f2ee']
]
export const hasGroom=p=>typeof p.hair==='string'?/^[a-f0-9]{16}$/.test(p.hair):p.source==='brandon'&&[1,2,3,4].includes(p.hair)
export function parseHairColor(value){
 if(typeof value!=='string')return null
 const hex=value.trim().replace(/^#/,'')
 return /^[a-f0-9]{6}$/i.test(hex)?'#'+hex.toLowerCase():null
}
export function colorName(color){
 if(!color)return 'Original'
 return hairPalette.find(([,hex])=>hex===parseHairColor(color))?.[0]||'Custom'
}
