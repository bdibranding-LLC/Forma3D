const clamp=x=>Math.max(0,Math.min(1,x))
function ramp(a,b,x){
 const t=clamp((x-a)/(b-a))
 return t*t*(3-2*t)
}

// Use distances in the original video frame. The square tracking crop can
// be much larger than the face, especially for head-to-toe footage.
export function expressionSample(scores,points,{width,height}){
 const span=(a,b)=>Math.hypot((points[a].x-points[b].x)*width,(points[a].y-points[b].y)*height)
 if(![13,14,33,61,133,145,159,291,362,374,386,263].every(i=>
  Number.isFinite(points[i]?.x)&&Number.isFinite(points[i]?.y)))return scores
 const mouth=span(61,291)
 const quality=ramp(12,42,mouth)
 const fine=.05+.95*quality
 const broad=.35+.65*quality
 const value=(key,rest=0,gain=1)=>clamp(((scores[key]??0)-rest)*gain/(1-rest))
 const result={...scores}
 // The observed opening responds promptly to speech. The jaw score is
 // steadier in profile and when the lips narrow into a small round vowel.
 const gap=span(13,14)/Math.max(1,mouth,.42*span(33,263))
 const open=clamp((gap-.012)*2.1)
 const part=ramp(.012,.085,gap)
 const jaw=value('jawOpen',.028,1.38)
 const measured=.68*quality
 result.jawOpen=broad*(measured*open+(1-measured)*jaw)
 result.mouthClose=Math.min(result.jawOpen,value('mouthClose',.06)*fine*(1-part))
 result.browInnerUp=value('browInnerUp',.045,1.24)*broad
 const smile=Math.max(value('mouthSmileLeft'),value('mouthSmileRight'))
 result.mouthPucker=value('mouthPucker',.14)*fine*(1-smile)
 result.mouthFunnel=value('mouthFunnel',.05)*broad
 for(const [side,outer,inner,top,bottom] of [['Left',263,362,386,374],['Right',33,133,159,145]]){
  const set=(name,n)=>{result[name+side]=clamp(n)}
  const channel=(name,rest,gain)=>value(name+side,rest,gain)
  const happy=channel('mouthSmile',.035,1.42)*broad
  const sad=channel('mouthFrown',.045,1.25)*broad
  const lift=Math.max(0,happy-sad)
  set('mouthDimple',channel('mouthDimple',.17)*fine*(1-.65*lift))
  set('noseSneer',channel('noseSneer',.085)*fine)
  set('mouth',channel('mouth',.06)*fine)
  set('jaw',channel('jaw',.045)*fine)
  set('mouthSmile',lift)
  set('mouthFrown',sad-happy)
  set('mouthStretch',channel('mouthStretch',.045)*fine*(1-lift))
  set('mouthUpperUp',part*Math.max(lift*.66,channel('mouthUpperUp',.045)*broad))
  set('mouthLowerDown',part*channel('mouthLowerDown',.04)*broad)
  set('cheekSquint',Math.max(.82*lift,channel('cheekSquint',.04)*fine))

  // The eye can be fully closed well before the classifier reaches 1.
  // Require both a narrowing eyelid gap and a blink signal for that boost.
  const ratio=span(top,bottom)/Math.max(1,span(outer,inner))
  const closure=ramp(.29,.105,ratio)*ramp(.1,.31,channel('eyeBlink'))*quality
  const blink=Math.max(closure,channel('eyeBlink',.11,1.23)*broad)
  const wide=channel('eyeWide',.065,1.2)*broad
  const squint=Math.max(lift*.33,channel('eyeSquint',.29)*fine)
  set('eyeBlink',blink)
  set('eyeSquint',(squint-wide)*(1-blink))
  set('eyeWide',(wide-squint)*(1-blink))
  const down=channel('browDown',.08)*broad
  set('browDown',down)
  set('browOuterUp',channel('browOuterUp',.155,1.24)*broad*(1-down))
 }
 return result
}
