// A piercing is an attachment recipe. Raw triangles belong to the editable
// v48 surfaces, never to the locked head or the uploaded jewelry mesh.
export const maxPiercings = 24
export const siteNames = Object.freeze({
  lobe:'Lobe', helix:'Helix', nostril:'Nostril', septum:'Septum', brow:'Eyebrow', lip:'Lip', navel:'Navel'
})
export const styleNames = Object.freeze({
  stud:'Stud', round:'Round', princess:'Princess', pave:'Pavé',
  disc:'Disc', bezel:'Bezel', hoop:'Hoop', slim:'Slim',
  huggie:'Huggie', cross:'Cross', barbell:'Barbell', import:'Imported'
})
const studWidths={round:6,princess:6,pave:7,disc:7,bezel:7}
export const earStud=style=>Object.hasOwn(studWidths,style)
export const earHoop=style=>['slim','huggie','cross'].includes(style)
export const earring=style=>earStud(style)||earHoop(style)
export const hasStone=({style,gem})=>earStud(style)?style!=='disc':!earHoop(style)&&style!=='import'&&gem
export const dropLimits=[8,28,.5]
const gaugeFor=style=>style==='cross'||style==='huggie'?1.6:1.4
// A drop hangs from the lobe. Moving it to the upper rim keeps the hinged
// band. Other sites retain the closest basic shape and the chosen finishes.
function forSite(site,style){
  if(site==='lobe')return style
  if(site==='helix')return style==='cross'?'huggie':style
  return earHoop(style)?'hoop':earStud(style)?'stud':style
}
export const stylesFor=site=>Object.keys(styleNames).filter(style=>forSite(site,style)===style)
export const centered = site => site==='septum' || site==='navel'
export const piercingLimits = {
  x:[-12,12,.1], y:[-12,12,.1], clearance:[-2,6,.1], angle:[-180,180,1],
  gauge:[.6,3,.1], roughness:[.05,.85,.01]
}
export const sizeLimits = style => earStud(style)?[2,14,.1]:earHoop(style)?[8,24,.5]:({
  stud:[1.5,14,.1], hoop:[6,32,.5], barbell:[5,28,.5], import:[2,40,.5]
})[style]

function defaultSize(site,style){
  if(earStud(style))return site==='helix'?4:studWidths[style]
  if(earHoop(style))return site==='helix'?12:16
  if(style==='hoop')return site==='nostril'?9:site==='septum'?10:13
  if(style==='barbell')return 11
  if(style==='import')return 8
  return site==='nostril'?3:5
}

export function newPiercing(site='lobe',style='stud'){
  style=forSite(site,style)
  return {id:crypto.randomUUID(), enabled:true, site, side:centered(site)?'center':'left', style,
    size:defaultSize(site,style), gauge:gaugeFor(style), ...(style==='cross'?{drop:16}:{}),
    angle:0, clearance:0, x:0, y:0,
    metal:'#e6b660', stone:'#b9e5ff', gem:true, roughness:.22}
}
export function piercingName(piece){
  const side={left:'Left ',right:'Right ',both:'',center:''}[piece.side]
  return side+siteNames[piece.site]+(piece.side==='both'?' pair':'')
}
export function changePiercing(piece,patch){
  const next={...piece}
  const site=patch.site??piece.site,style=forSite(site,patch.style??piece.style)
  if(patch.site && patch.site!==piece.site){
    delete next.anchor
    next.x=next.y=0
    next.side=centered(patch.site)?'center':piece.side==='center'?'left':piece.side
    if(piece.size===defaultSize(piece.site,piece.style))next.size=defaultSize(patch.site,piece.style)
  }
  if(style!==piece.style){
    const sameFamily=earStud(style)&&earStud(piece.style)||earHoop(style)&&earHoop(piece.style)
    if(!sameFamily||piece.size===defaultSize(piece.site,piece.style))next.size=defaultSize(site,style)
    if(piece.gauge===gaugeFor(piece.style))next.gauge=gaugeFor(style)
    if(style==='cross')next.drop=16
  }
  Object.assign(next,patch,{style})
  if(style!=='cross')delete next.drop
  if(!next.anchor)delete next.anchor
  if(next.style!=='import')delete next.piercingKey
  return next
}
export function splitPiercing(piece){
  return [{...piece,side:'left'},{...structuredClone(piece),id:crypto.randomUUID(),side:'right'}]
}

function validAnchor(site,a){
  if(a===undefined)return true
  const count=site==='navel'?7852:80902
  return a!==null && Number.isInteger(a.triangle) && a.triangle>=0 && a.triangle<count &&
    (centered(site)?a.side==='center':['left','right'].includes(a.side)) &&
    Array.isArray(a.weights) && a.weights.length===3 &&
    a.weights.every(n=>Number.isFinite(n)&&n>=-1e-6&&n<=1.000001) &&
    Math.abs(a.weights.reduce((sum,w)=>sum+w,0)-1)<1e-5
}
export function validPiercing(piece){
  if(!piece || typeof piece!=='object' || Array.isArray(piece))return false
  const {id,enabled,site,side,style,gem,metal,stone,anchor,piercingKey}=piece
  return typeof id==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id) &&
    typeof enabled==='boolean' && typeof gem==='boolean' &&
    typeof site==='string' && Object.hasOwn(siteNames,site) &&
    typeof style==='string' && Object.hasOwn(styleNames,style) && forSite(site,style)===style &&
    (style!=='cross'||Number.isFinite(piece.drop)&&piece.drop>=dropLimits[0]&&piece.drop<=dropLimits[1]) &&
    (centered(site)?side==='center':['left','right','both'].includes(side)) &&
    [metal,stone].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c)) &&
    Object.entries({...piercingLimits,size:sizeLimits(style)}).every(([k,[low,high]])=>
      Number.isFinite(piece[k])&&piece[k]>=low&&piece[k]<=high) &&
    validAnchor(site,anchor) && (style!=='import'||
      typeof piercingKey==='string'&&/^[a-f0-9-]{36}\.(glb|obj)$/.test(piercingKey))
}
export function validPiercings(list){
  return Array.isArray(list)&&list.length<=maxPiercings&&list.every(validPiercing)&&
    new Set(list.map(piece=>piece.id)).size===list.length
}
export function activePiercings(project){
  return project.source==='brandon'&&validPiercings(project.piercings)?project.piercings.filter(p=>p.enabled):[]
}
export function piercingSummary(project){
  const count=activePiercings(project).reduce((n,p)=>n+(p.side==='both'?2:1),0)
  return count?count+(count===1?' piercing':' piercings'):null
}
