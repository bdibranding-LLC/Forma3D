import test from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
// The parser that ships with the bundler, so this adds no dependency.
import {parseAst} from 'rolldown/parseAst'
import {languages,translator,localNumber} from '../src/languages.js'

// Text the editor shows as it is in every language: names, formats, units.
const unchanged=new Set(['Forma3D','bdibranding LLC','EV','px ·','px)','MB','MiB','PNG','PNG ·','· PNG','(.zip)','(.forma3d)',
 '(.glb + .forma.json)','(PNG · WebM)','Tripo','Meshy','Blender','Blender 5.2','HSRD-100','LOD','FPS','FPS ·','fps ·','30 fps ·',
 'CC BY 4.0','· SHA-256','/ 256 MiB','#HEX','Poly Haven · Jenelle van Heerden · CC0','Brandon · BodyRig','Cycles','> 0.75 s','&gt; 0.75 s',
 'PNG, JPEG, WebP · 20 MB'])
const lookups=['t','s','tr','say'],spoken=['aria-label','title','placeholder','alt','label']
const words=text=>/[A-Za-z]{2}/.test(text)&&!/^[a-z0-9_.#-]+$/.test(text.trim())
const string=node=>node?.type==='Literal'&&typeof node.value==='string'
const walk=(node,visit,parents=[])=>{
 if(!node||typeof node!=='object')return
 if(Array.isArray(node)){for(const item of node)walk(item,visit,parents);return}
 if(node.type){visit(node,parents);parents=[...parents,node]}
 for(const name in node)if(name!=='type')walk(node[name],visit,parents)
}
// React's rule for text between tags: trim each line, drop empty ones, join with spaces.
const between=raw=>{
 const lines=raw.split(/\r\n|\n|\r/)
 return lines.map((line,i)=>{let text=line.replace(/\t/g,' ');if(i)text=text.replace(/^ +/,'');if(i<lines.length-1)text=text.replace(/ +$/,'');return text}).filter(Boolean).join(' ').trim()
}
const sources=readdirSync('src').filter(name=>/\.jsx?$/.test(name)&&!/^(locale|languages)\b/.test(name))
 .map(name=>{const code=readFileSync('src/'+name,'utf8');return {name,code,ast:parseAst(code,{lang:'jsx'})}})
const line=(code,node)=>code.slice(0,node.start).split('\n').length

test('every other language has a name and a table of its own',()=>{
 assert.deepEqual(Object.keys(languages).slice(0,1),['en'])
 for(const [code,{name,messages}] of Object.entries(languages)){
  assert.match(code,/^[a-z]{2}$/);assert.ok(name)
  if(code!=='en')assert.ok(Object.keys(messages).length>2000,code+' has a full table')
 }
 const options=readFileSync('server/preferences.mjs','utf8')
 assert.match(options,/language:Object\.keys\(languages\)/,'the server accepts exactly the languages the editor offers')
})

test('each table entry keeps the values of its English text and no key repeats',()=>{
 const marks=text=>[...text.matchAll(/\{(\w+)\}/g)].map(match=>match[1]).sort().join()
 for(const [code,{messages}] of Object.entries(languages)){
  if(code==='en')continue
  let written=0
  walk(parseAst(readFileSync('src/locale.'+code+'.js','utf8')),node=>{if(node.type==='Property')written++})
  assert.equal(written,Object.keys(messages).length,code+': a key is written twice')
  for(const [key,value] of Object.entries(messages)){
   assert.ok(value.trim(),code+': empty text for '+key)
   assert.equal(marks(value),marks(key),code+': {values} differ in '+key)
   assert.equal(/^\s/.test(key),/^\s/.test(value),code+': leading space differs in '+key)
   assert.equal(/\s$/.test(key),/\s$/.test(value),code+': trailing space differs in '+key)
  }
 }
})

test('a note after ## picks a meaning and is never shown',()=>{
 const es=translator('es'),en=translator('en')
 assert.deepEqual([es('Build'),es('Build##body')],['Compilación','Complexión'])
 assert.deepEqual([en('Build'),en('Build##body'),en('Missing##note')],['Build','Build','Missing'])
 assert.equal(es('Not in the table##note'),'Not in the table')
 assert.equal(es('Keep {count} local copies',{count:3}),'Conservar 3 copias locales')
 assert.deepEqual([localNumber('es','1.5 mm'),localNumber('en','1.5 mm'),localNumber('xx','1.5')],['1,5 mm','1.5 mm','1.5'])
})

test('all text written into the interface is looked up, and every lookup has a translation',()=>{
 const missing=[],bare=[],paired=[]
 for(const {name,code,ast} of sources)walk(ast,(node,parents)=>{
  const where=name+':'+line(code,node)+' '
  // t('…'), and the direct forms translator(language)('…') and pageText()('…').
  const direct=node.type==='CallExpression'&&node.callee.type==='CallExpression'&&['translator','pageText'].includes(node.callee.callee.name)
  if(direct||node.type==='CallExpression'&&node.callee.type==='Identifier'&&lookups.includes(node.callee.name)){
   const [first,second]=node.arguments
   if(string(first)&&string(second))paired.push(where+first.value)
   if(string(first)&&words(first.value)&&!unchanged.has(first.value))
    for(const [language,{messages}] of Object.entries(languages))
     if(language!=='en'&&!Object.hasOwn(messages,first.value))missing.push(where+language+': '+first.value)
  }
  if(node.type==='JSXText'){const text=between(node.value);if(words(text)&&!unchanged.has(text))bare.push(where+text)}
  if(node.type==='JSXAttribute'&&spoken.includes(node.name.name)&&string(node.value)&&words(node.value.value)&&!unchanged.has(node.value.value))
   bare.push(where+node.name.name+'="'+node.value.value+'"')
  // A string that reaches the screen through ?:, &&, || or + without a lookup.
  if(string(node)&&name.endsWith('.jsx')&&words(node.value.trim())&&!unchanged.has(node.value.trim())){
   let child=node
   for(let i=parents.length-1;i>=0;i--){
    const parent=parents[i]
    if(parent.type==='ConditionalExpression'&&parent.test!==child||parent.type==='LogicalExpression'||
     parent.type==='BinaryExpression'&&parent.operator==='+'||parent.type==='ParenthesizedExpression'){child=parent;continue}
    if(parent.type==='JSXExpressionContainer'){
     const holder=parents[i-1]
     if(/JSXElement|JSXFragment/.test(holder.type)||holder.type==='JSXAttribute'&&spoken.includes(holder.name.name))bare.push(where+node.value)
    }
    break
   }
  }
  // Data kept as [English] for a lookup when shown, such as ['Shoulder level'].
  const holder=parents.at(-1)
  if(node.type==='ArrayExpression'&&node.elements.length===1&&string(node.elements[0])&&/^[A-Z][a-z]+( |$|#)/.test(node.elements[0].value)&&
   holder.type!=='CallExpression'&&!(holder.type==='Property'&&holder.key.name==='keys'))
   for(const [language,{messages}] of Object.entries(languages))
    if(language!=='en'&&!Object.hasOwn(messages,node.elements[0].value))missing.push(where+language+': '+node.elements[0].value)
 })
 assert.deepEqual(paired,[],'text for another language belongs in its table, not beside the English')
 assert.deepEqual(bare,[],'interface text without a lookup: wrap it, for example {t(\'Save\')}')
 assert.deepEqual(missing,[],'lookups with no entry in a language table')
})

test('no part of the editor asks which language is chosen in order to pick its words',()=>{
 const found=[]
 for(const {name,code,ast} of sources)walk(ast,node=>{
  if(node.type==='BinaryExpression'&&/^[!=]==?$/.test(node.operator)&&[node.left,node.right].some(side=>string(side)&&side.value!=='en'&&Object.hasOwn(languages,side.value))&&
   /language/i.test(code.slice(node.start,node.end)))found.push(name+':'+line(code,node))
 })
 assert.deepEqual(found,[])
})

// Messages raised by the editor's logic and the local server reach the screen
// through say(). The tools for connected AI apps (server/mcp*) answer in English.
test('every message the editor or the local server can raise has a translation',()=>{
 const server=readdirSync('server').filter(f=>f.endsWith('.mjs')&&!f.startsWith('mcp'))
  .map(name=>{const code=readFileSync('server/'+name,'utf8');return {name:'server/'+name,code,ast:parseAst(code)}})
 const raised=new Set(['Error','TypeError','RangeError','demand','check','fail','requireValue','verify','refuse','reject','bad','invalid'])
 const called=node=>/^(Call|New)Expression$/.test(node.type)&&raised.has(node.callee.name??node.callee.property?.name)
 const missing=[]
 let seen=0
 for(const {name,code,ast} of [...sources,...server])walk(ast,(node,parents)=>{
  const text=string(node)?node.value:node.type==='TemplateLiteral'&&!node.expressions.length?node.quasis[0].value.cooked:null
  if(text==null||!/^[A-Z][a-z]/.test(text)||!text.includes(' ')||text.length<10)return
  // Anywhere inside the arguments: a message is often chosen with ?: or built with +.
  if(!parents.some((parent,i)=>called(parent)&&parents[i+1]!==parent.callee&&(parents[i+1]??node)!==parent.callee))return
  seen++
  for(const [language,{messages}] of Object.entries(languages))
   if(language!=='en'&&!Object.hasOwn(messages,text))missing.push(name+':'+line(code,node)+' '+language+': '+text)
 })
 assert.ok(seen>500,'the scan still finds the messages')
 assert.deepEqual(missing,[])
})

test('say shows a raised message in the language on screen, and by its opening when a name follows',async()=>{
 const {say,speak}=await import('../src/languages.js')
 try{
  speak('es')
  assert.equal(say('Choose a GLB file.'),'Elige un archivo GLB.')
  assert.equal(say('Missing file: jacket.glb'),'Falta el archivo: jacket.glb')
  assert.equal(say('Damaged file: a b.glb'),'Archivo dañado: a b.glb')
  assert.equal(say('Something nobody wrote down'),'Something nobody wrote down')
  assert.equal(say(undefined),'')
  assert.equal(say(say('Choose a GLB file.')),'Elige un archivo GLB.')
  speak('en')
  assert.equal(say('Choose a GLB file.'),'Choose a GLB file.')
  speak('zz')
  assert.equal(say('Missing file: x'),'Missing file: x')
 }finally{speak('en')}
})
