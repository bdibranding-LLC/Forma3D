// Encode lossless RGB without a browser canvas, color conversion, or
// premultiplied alpha. The browser worker and older saved bodies share this.
const table=Uint32Array.from({length:256},(_,i)=>{
 for(let b=0;b<8;b++)i=(i>>>1)^((i&1)?0xedb88320:0)
 return i
})
function chunk(name,bytes){
 const out=new Uint8Array(12+bytes.length),view=new DataView(out.buffer)
 view.setUint32(0,bytes.length)
 out.set(new TextEncoder().encode(name),4)
 out.set(bytes,8)
 let sum=-1
 for(let i=4;i<8+bytes.length;i++)sum=(sum>>>8)^table[(sum^out[i])&255]
 view.setUint32(out.length-4,~sum)
 return out
}

export function encodeRGB(data,n,compress){
 const channels=data.length===n*n*3?3:4
 const header=new Uint8Array(13),view=new DataView(header.buffer)
 view.setUint32(0,n);view.setUint32(4,n)
 header[8]=8;header[9]=2
 const line=n*3+1,pixels=new Uint8Array(line*n)
 for(let y=0;y<n;y++){
  let d=y*line
  pixels[d++]=1 // Sub filter
  for(let x=0;x<n;x++){
   const i=(y*n+x)*channels
   for(let k=0;k<3;k++)pixels[d++]=data[i+k]-(x?data[i+k-channels]:0)
  }
 }
 const chunks=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
  chunk('IDAT',compress(pixels,{level:2})),chunk('IEND',new Uint8Array())]
 const result=new Uint8Array(chunks.reduce((total,a)=>total+a.length,0))
 let offset=0
 for(const bytes of chunks){result.set(bytes,offset);offset+=bytes.length}
 return result
}
export function encodeSkinMaps({diffuse,normal,surface,size},compress){
 return [diffuse,normal,surface].map(map=>encodeRGB(map,size,compress))
}
