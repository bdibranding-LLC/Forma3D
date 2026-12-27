// Forma's editorial collections. The first key links a cut to the local index.
// Presentation describes styling only. Frame, character and source sex are never inputs.
const cuts={
 'Caesar':['Caesar crop','Male','Cropped'],
 'Flow':['Loose flow','Neutral','Loose'],
 'Bob':['Classic bob','Female','Loose'],
 'Buzz cut':['Close buzz','Neutral','Cropped'],
 'Mullet':['Layered mullet','Neutral','Layered'],
 'Faux hawk':['Faux hawk','Male','Lifted'],
 'Dreadlocks':['Locs','Neutral','Dreadlocks'],
 'Lob':['Long bob','Female','Loose'],
 'Afro':['Afro','Neutral','Natural'],
 'Ponytail':['Ponytail','Neutral','Tied back'],
 'Comb over':['Side sweep','Male','Parted'],
 'Finger wave':['Sculpted waves','Neutral','Sculpted'],
 'Receding':['Open hairline','Male','Receding'],
 'Mohawk':['Mohawk','Neutral','Lifted'],
 'Spiky':['Spiked crop','Male','Lifted'],
 'Pompadour':['Pompadour','Male','Lifted'],
 'Afro puff':['Puff','Female','Tied back'],
 'Cornrows':['Cornrows','Neutral','Braided'],
 'Headband braid':['Crown braid','Female','Braided'],
 'High top':['High top','Male','Lifted'],
 'Pixie':['Pixie cut','Female','Cropped'],
 'French braid':['French braid','Female','Braided'],
 'Quiff':['Textured quiff','Male','Lifted'],
 'Crew cut':['Crew cut','Male','Cropped'],
 'Bun':['Full bun','Neutral','Updo'],
 'Bouffant':['Bouffant','Female','Lifted'],
 'Box braids':['Box braids','Neutral','Braided'],
 'Cap':['Scalp cap','Neutral','Cropped'],
 'Curtains':['Curtain layers','Neutral','Parted'],
 'Dutch braid':['Dutch braid','Female','Braided'],
 'Ear tuck':['Tucked layers','Neutral','Layered'],
 'Flat top':['Flat top','Male','Lifted'],
 'Half bun':['Half-up bun','Neutral','Updo'],
 'Knot':['Knotted hair','Neutral','Updo'],
 'Pigtails':['Twin tails','Female','Tied back'],
 'Top knot':['Top knot','Neutral','Updo'],
 'Bob wig':['Short wig','Female','Wig'],
 'Lob wig':['Long wig','Female','Wig']
}
export const presentations=['Male','Female','Neutral']
export const lengths=['Short','Medium','Long']
export const families=Object.values(cuts).map(x=>x[0]).sort()
export const types=[...new Set(['Straight','Wavy','Curly','Braided','Dreadlocks','Twisted','Coily',...Object.values(cuts).map(x=>x[2])])]
export const defaultFit={position:[0,0,0],rotation:[0,0,0],scale:1}
export const hairValue=(style,source)=>source==='brandon'?style.id:style.root
// Style names are a collection and a number; only the collection is translated.
export const styleName=(t,{label,base})=>base&&label.startsWith(base.family+' ')?t(base.family)+label.slice(base.family.length):label
export const selectedHair=(library,p)=>library.find(s=>hairValue(s,p.source)===p.hair)
const synonyms={locs:'Dreadlocks',dreads:'Dreadlocks',locks:'Dreadlocks',braid:'Braided',braids:'Braided',curls:'Curly',waves:'Wavy',twists:'Twisted',unisex:'Neutral',mid:'Medium',pigtails:'Twin tails',lob:'Long bob',combover:'Side sweep',spiky:'Spiked crop'}
const normalize=value=>value.toLowerCase().replace(/[^a-z0-9\p{L}]+/gu,' ').trim()
export function buildTags(styles,measures={}){
 return styles.map(s=>{
  const [collection,shelf,shape]=cuts[s.family]
  const tags=measures[s.root]?.tags||[]
  const texture={Buzz:'Cropped',Straight:'Straight',Wavy:'Wavy',Curly:'Curly',Braided:'Braided',Twisted:'Twisted'}[s.texture]
  const traits=new Set([texture,shape].filter(Boolean))
  if(['Afro','Afro puff'].includes(s.family)&&texture==='Curly')traits.add('Coily')
  if(s.family==='Afro puff')traits.add('Updo')
  if(['Half bun','Top knot','Bun'].includes(s.family))traits.add('Tied back')
  if(['Dutch braid','French braid'].includes(s.family))traits.add('Tied back')
  const m=measures[s.root]
  const length=m?((m.lowPointMm<=1480||m.medianStrandMm>=165||s.length>=7&&traits.has('Tied back'))?'Long':
    (m.medianStrandMm<48&&m.lowPointMm>1550&&m.heightMm<225&&s.length<=5)?'Short':'Medium'):
    (!s.length||s.length<=3)?'Short':(s.length<=6?'Medium':'Long')
  // Editorial suggestions for mixed collections, with no dependency on the source character.
  let presentation=shelf
  if(m&&shelf==='Neutral'&&['Dreadlocks','Cornrows','Box braids','Ponytail','Flow','Bun','Top knot','Mullet','Half bun'].includes(s.family)){
   if(tags.includes('Close fit')||m.widthMm<=185&&tags.includes('Back volume'))presentation='Male'
   else if(tags.includes('Asymmetric')&&length!=='Short'||tags.includes('Forward fringe')&&length==='Long')presentation='Female'
  }
  const base={family:collection,presentation,length,types:[...traits],tags}
  const variant=s.label.split(' ').at(-1)
  const label=collection+' '+variant
  return {root:s.root,id:s.id,label,base,variant:+variant,strands:s.strands,approx:s.approxWidths>0,incomplete:s.missingPieces.length>0,unverified:s.flags.includes('Unsupported attachment frame')}
 })
}
export function browseLibrary(styles,overrides={}){
 const sorted=styles.map(s=>{
  const custom=overrides[s.root]
  const value=custom?{...s.base,...custom}:s.base
  const words=normalize([s.label,value.family,value.presentation,value.length,...value.types,...value.tags].join(' '))
  return {...s,...value,edited:!!custom,words}
 })
 // Mix families on the first page so a large family cannot crowd out the others.
 return sorted.sort((a,b)=>a.variant-b.variant||a.family.localeCompare(b.family))
}
export function makeLibrary(styles,overrides={},measures={}){
 return browseLibrary(buildTags(styles,measures),overrides)
}
// Accents are dropped on both sides, so "rizado" finds "Rizado" and "pequeno" finds "pequeño".
const plain=value=>normalize(value.normalize('NFD').replace(/\p{M}+/gu,''))
const shown=new WeakMap()
// The same terms as the search words, in the language on screen.
function shownWords(s,t){
 let cache=shown.get(t)
 if(!cache)shown.set(t,cache=new WeakMap())
 let words=cache.get(s)
 if(words===undefined)cache.set(s,words=plain([styleName(t,s),s.family,s.presentation,s.length,...s.types,...s.tags].map(x=>t(x)).join(' ')))
 return words
}
export function matchStyle(s,{presentation,length,type,family,q,shape},t){
 if((presentation&&s.presentation!==presentation)||(length&&s.length!==length)||(type&&!s.types.includes(type))||(family&&s.family!==family)||(shape&&!s.tags.includes(shape)))return false
 if(!q)return true
 const local=t?shownWords(s,t):''
 return plain(q).split(' ').every(w=>{
  if(['male','female','neutral'].includes(w))return s.presentation.toLowerCase()===w
  if(t&&['Male','Female','Neutral'].some(p=>plain(t(p))===w))return plain(t(s.presentation))===w
  return s.words.includes(w)||local.includes(w)||(Object.hasOwn(synonyms,w)&&s.words.includes(synonyms[w].toLowerCase()))
 })
}
