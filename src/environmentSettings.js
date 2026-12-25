export const environmentDefaults = {
  room: {
    kind:'room', width:6, depth:5, height:3,
    wallColor:'#9CB6AD', floorColor:'#B98252', trimColor:'#F5EAD4',
    window:true, door:true, doorLeaf:false, doorAngle:0,
  },
  terrain: {
    kind:'terrain', width:24, depth:24, relief:2.4, seed:17,
    trees:28, groundColor:'#86A259', treeColor:'#34735B', rocks:true,
  },
}

// The editor, saved recipes and geometry generator share the same limits.
export const environmentRanges = {
  room:{width:[3,16], depth:[3,16], height:[2.4,6], doorAngle:[0,90]},
  terrain:{width:[10,80], depth:[10,80], relief:[0,8], seed:[1,9999], trees:[0,120]},
}

export function normalizeEnvironment(settings) {
  const kind = settings?.kind === 'terrain' ? 'terrain' : 'room'
  const result = {...environmentDefaults[kind]}
  if(settings?.filmSet===true)result.filmSet=true
  for (const [key, fallback] of Object.entries(result)) {
    const value = settings?.[key]
    if (typeof value !== typeof fallback) continue
    if (typeof value === 'number' && Number.isFinite(value)) {
      const [min, max] = environmentRanges[kind][key]
      const bounded = Math.min(max, Math.max(min, value))
      result[key] = key === 'trees' || key === 'seed' || key === 'doorAngle' ? Math.round(bounded) : bounded
    } else if (typeof value === 'boolean') result[key] = value
    else if (key.endsWith('Color') && /^#[\da-f]{6}$/i.test(value)) result[key] = value.toUpperCase()
  }
  const ints=(a,len,max,min=0)=>Array.isArray(a)&&a.length===len&&a.every(v=>Number.isInteger(v)&&v>=min&&v<=max)
  if(kind==='room'&&Array.isArray(settings?.walls)&&settings.walls.length<=96&&settings.walls.every(w=>
     ints(w,5,12)&&w[4]<=2&&(w[0]!==w[2]||w[1]!==w[3])))result.walls=settings.walls
  if(kind==='terrain'){
    if(result.filmSet&&settings.canopy===true)result.canopy=true
    if(ints(settings?.heights,33*33,600,-400))result.heights=settings.heights
    if(Array.isArray(settings?.grove)&&settings.grove.length<=256&&settings.grove.every(p=>ints(p,2,1000)))result.grove=settings.grove
  }
  return result
}

export function elevation(heights,u,v){
 if(!heights)return 0
 const x=u*32,y=v*32,a=Math.min(31,Math.floor(x)),b=Math.min(31,Math.floor(y))
 const row=i=>heights[i*33+a]*(a+1-x)+heights[i*33+a+1]*(x-a)
 return (row(b)*(b+1-y)+row(b+1)*(y-b))/100
}
