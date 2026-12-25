import {swatchSampler} from './materialPreview.js'

const render=swatchSampler()
self.onmessage=event=>{
 const pair=render(event.data)
 self.postMessage(pair,pair.map(pixels=>pixels.buffer))
}
