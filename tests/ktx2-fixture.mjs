// A small KTX2 texture built by hand, so the real Basis Universal transcoder
// can be tested without a downloaded sample. Each 4x4 block is a UASTC
// solid-colour block, the simplest block the format has.
export function solidBlock(rgba){
 const block=new Uint8Array(16);let at=0
 const put=(value,bits)=>{for(let i=0;i<bits;i++,at++)if(value>>i&1)block[at>>3]|=1<<(at&7)}
 put(23,5)
 for(const channel of rgba)put(channel,8)
 return block
}
// `colours` is one RGBA colour per block, row by row.
export function ktx2(blocksWide,blocksHigh,colours,{supercompression=0}={}){
 const data=new Uint8Array(colours.length*16)
 colours.forEach((colour,i)=>data.set(solidBlock(colour),i*16))
 const dfdSize=44,dfdAt=104,dataAt=Math.ceil((dfdAt+dfdSize)/16)*16
 const out=new Uint8Array(dataAt+data.length),view=new DataView(out.buffer)
 out.set([0xAB,0x4B,0x54,0x58,0x20,0x32,0x30,0xBB,0x0D,0x0A,0x1A,0x0A])
 ;[0,1,blocksWide*4,blocksHigh*4,0,0,1,1,supercompression,dfdAt,dfdSize,0,0].forEach((n,i)=>view.setUint32(12+i*4,n,true))
 view.setBigUint64(80,BigInt(dataAt),true);view.setBigUint64(88,BigInt(data.length),true);view.setBigUint64(96,BigInt(data.length),true)
 view.setUint32(dfdAt,dfdSize,true);view.setUint16(dfdAt+8,2,true);view.setUint16(dfdAt+10,40,true)
 // UASTC colour model, BT.709 primaries, sRGB transfer, 4x4 blocks of 16 bytes.
 out.set([166,1,2,0,3,3,0,0,16,0,0,0,0,0,0,0],dfdAt+12)
 out[dfdAt+30]=127;out[dfdAt+31]=3
 view.setUint32(dfdAt+40,0xFFFFFFFF,true)
 out.set(data,dataAt)
 return out
}
