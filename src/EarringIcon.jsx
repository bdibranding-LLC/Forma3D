// The same swatches drive the design grid and the miniature in Worn.
function Cut({square=false,stone}){
 return <g>
  <path d={square?'M-10-10H10V10H-10Z':'M-5-11H5L11-5V5L5 11H-5L-11 5V-5Z'} fill={stone}/>
  <path d="M-10-5 -4-4 -5-10 0-5 5-10 4-4 10-5 5 0 4-4 -4-4 -5 0Z" fill="white" opacity=".85"/>
  <path d="M-10 5 -4 4 -5 10 0 5 5 10 4 4 10 5 5 0 4 4 -4 4 -5 0Z" fill="#170d25" opacity=".53"/>
  <path d="M-5 0 -4-4 4-4 5 0 4 4 -4 4Z" fill="white" opacity=".18"/>
  <path d="M-10-5 -5 0 -10 5M5-10 0-5 -5-10M4-4 10-5 10 5 5 0Z" fill="#230f30" opacity=".26"/>
  <path d="M-10 5 -5 0 -4 4M4 4 5 0 10 5M5 10 0 5 -5 10Z" fill="white" opacity=".56"/>
  {square&&<path d="M-10-10 -4-4 -10-5M10-10 4-4 5-10M10 10 4 4 10 5M-10 10 -4 4 -5 10" fill="white" opacity=".65"/>}
 </g>
}

export default function EarringIcon({shape,metal,wire,piece}){
 const band=shape==='huggie'||shape==='cross'
 if(band||shape==='slim')return <g transform={shape==='cross'?'translate(28 11) scale(.61)':'translate(28 21)'}>
  <g transform="rotate(24)">
   <ellipse rx="12" ry="17" stroke={wire} strokeWidth="2.3" fill="none"/>
   <path d="M10-9A12 17 0 1 1-6-14.7" fill="none" stroke={metal} strokeWidth={band?7:3.7}/>
   <path d="M10-9A12 17 0 1 1-6-14.7" fill="none" stroke={wire} strokeWidth={band?5.4:2.2}/>
   <path d="M-3 13 -5 19" stroke="#24142e" opacity=".65" strokeWidth=".85"/>
  </g>
  {shape==='cross'&&<g transform="translate(-3 19)">
   <ellipse rx="2.8" ry="4.3" fill="none" stroke={metal} strokeWidth="1.9"/>
   <path d="M-2.7 3H2.7V11H11V16H2.7V33H-2.7V16H-11V11H-2.7Z" fill={wire} stroke={piece.metal}/>
  </g>}
 </g>
 const disc=shape==='disc'||shape==='bezel',square=shape==='princess'
 return <g transform="translate(23 24)">
  {disc&&<ellipse cx="15" cy="-7" rx="10" ry="13" fill={wire}/>}
  <path d="M0 0 18-9" stroke={wire} strokeWidth="4.5" strokeLinecap="round"/>
  {disc?<g transform="rotate(-12)">
   <ellipse cx="3" rx="14" ry="15" fill={wire}/>
   <ellipse rx="13" ry="15" fill={wire} stroke={piece.metal} strokeWidth="1.2"/>
   <ellipse rx="11.7" ry="13.7" fill={piece.metal} opacity=".68"/>
   {shape==='bezel'&&<g transform="scale(.54 .61)">
    <circle r="13" fill="#23162c"/><Cut stone={piece.stone}/>
   </g>}
  </g>:<g transform="rotate(-8)">
   {shape==='pave'?<>
    <rect x="-14" y="-14" width="28" height="28" rx="2" fill={piece.metal} stroke={wire} strokeWidth="2"/>
    {Array.from({length:9},(_,i)=><g key={i} transform={'translate('+((i%3-1)*8)+' '+((Math.floor(i/3)-1)*8)+') scale(.32)'}>
     <Cut stone={piece.stone}/>
    </g>)}
   </>:<g transform="scale(1.23)">
    {square?<rect x="-11" y="-11" width="22" height="22" fill={wire}/>:<circle r="12" fill={wire}/>}
    <Cut square={square} stone={piece.stone}/>
   </g>}
   {[45,135,225,315].map(a=><circle key={a} transform={'rotate('+a+')'} cx={shape==='pave'?18:square?16:13} r="2.35" fill={metal}/>)}
  </g>}
 </g>
}
