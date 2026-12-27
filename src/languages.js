import spanish from './locale.es.js'

// Interface text is written in English where it is used and looked up here.
// Each other language is one table keyed by that English text, so adding a
// language means adding one file and one line below. Project names, file
// names, notes and internal control values never pass through a table.
export const languages={
 en:{name:'English',messages:{}},
 es:{name:'Español',messages:spanish,decimal:','},
}

// Writes a number already formatted with a point the way the language does.
export const localNumber=(language,text)=>languages[language]?.decimal?text.replace('.',languages[language].decimal):text

// 'Build##body' and 'Build' are separate entries for one English word.
// The note after ## tells translators which meaning it is and is not shown.
const shown=key=>{const at=key.indexOf('##');return at<0?key:key.slice(0,at)}

function makeTranslator(messages){
 return (key,values)=>{
  // A label read from data may be missing; show nothing rather than fail.
  if(typeof key!=='string')return key??''
  const text=Object.hasOwn(messages,key)?messages[key]:shown(key)
  if(!values)return text
  return text.replace(/\{(\w+)\}/g,(token,name)=>Object.hasOwn(values,name)?String(values[name]):token)
 }
}

const translators=Object.fromEntries(Object.entries(languages).map(([code,{messages}])=>[code,makeTranslator(messages)]))
export const translator=language=>Object.hasOwn(translators,language)?translators[language]:translators.en

// Messages raised by the editor's logic and by the local server are written
// once, in English. say() shows one in the language on screen. A message built
// as a fixed opening plus a name ("Missing file: jacket.glb") is matched by its opening.
let spoken='en'
export const speak=language=>{spoken=Object.hasOwn(languages,language)?language:'en'}
const openings=Object.fromEntries(Object.entries(languages).map(([code,{messages}])=>
 [code,Object.keys(messages).filter(key=>key.endsWith(': ')).sort((a,b)=>b.length-a.length)]))
export function say(message){
 if(typeof message!=='string')return message??''
 const {messages}=languages[spoken]
 if(Object.hasOwn(messages,message))return messages[message]
 const start=openings[spoken].find(key=>message.startsWith(key))
 return start?messages[start]+message.slice(start.length):message
}
