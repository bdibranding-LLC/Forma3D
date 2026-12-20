// Keep positions stable. Tripo needs gaps for angles the user didn't supply.
export const angles=['Front','Left','Back','Right']
export const emptyViews=()=>angles.map(()=>null)

export function viewSlots(views,start){
 if(views[start])return [start]
 return angles.map((_,i)=>(start+i)%angles.length).filter(i=>!views[i])
}

export function putPhotos(views,start,photos){
 const slots=viewSlots(views,start)
 if(photos.length>slots.length)throw Error('Choose only enough photos to fill the empty views.')
 const next=[...views]
 photos.forEach((photo,i)=>{next[slots[i]]=photo})
 const images=next.filter(Boolean).map(photo=>photo.data)
 if(new Set(images).size!==images.length)throw Error('Choose a different photo for each view.')
 return next
}

export function swapViews(views,a,b){
 const next=[...views]
 next[a]=views[b]
 next[b]=views[a]
 return next
}

// Return just the reviewed pixels. A single-photo request never includes
// the other views, file names, or keys of saved references.
export function viewPayload(views,multi){
 if(!views[0])return null
 if(!multi)return {image:views[0].data}
 if(!views.slice(1).some(Boolean))return null
 return {images:views.map(photo=>photo?.data??null)}
}
