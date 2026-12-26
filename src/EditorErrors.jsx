import React from 'react'
import {errorReport} from './contextRecovery.js'
import {noteError} from './problemReport.js'
import {version} from '../package.json'
import './errorScreen.css'

// Catches an error while drawing the interface. The workspace and its save
// queue live above this component, so pending edits are still saved.
export default class EditorErrors extends React.Component{
 state={error:null,stack:'',copied:false}
 static getDerivedStateFromError(error){return {error,copied:false}}
 componentDidCatch(error,info){
  this.setState({stack:info?.componentStack??''})
  console.error(error)
  noteError(error,'interface')
 }
 componentDidUpdate(previous){
  if(this.state.error&&previous.resetKey!==this.props.resetKey)this.clear()
 }
 clear=()=>this.setState({error:null,stack:'',copied:false})
 details(){
  return errorReport(this.state.error,{version,stack:this.state.stack,agent:globalThis.navigator?.userAgent,where:this.props.where})
 }
 render(){
  const {error,copied}=this.state
  if(!error)return this.props.children
  const {language,undo,browse,flush}=this.props,es=language==='es'
  const then=action=>()=>{action();this.clear()}
  const reload=async()=>{
   try{await flush?.()}catch{}
   location.reload()
  }
  const copy=async()=>{
   try{await navigator.clipboard.writeText(this.details());this.setState({copied:true})}catch{}
  }
  return <section className="errorScreen" role="alert">
   <h2>{es?'Esta vista dejó de funcionar':'This view stopped working'}</h2>
   <p>{flush?(es?'Tus proyectos guardados están intactos y los cambios pendientes se siguen guardando.':
    'Your saved projects are intact and pending edits are still being saved.'):
    (es?'Vuelve a cargar Forma3D para continuar.':'Reload Forma3D to continue.')}</p>
   <div className="errorActions">
    <button className="primary" onClick={this.clear}>{es?'Intentar de nuevo':'Try again'}</button>
    {undo&&<button className="outline" onClick={then(undo)}>{es?'Deshacer el último cambio':'Undo last edit'}</button>}
    {browse&&<button className="outline" onClick={then(browse)}>{es?'Ver proyectos':'Browse projects'}</button>}
    <button className="outline" onClick={reload}>{es?'Recargar Forma3D':'Reload Forma3D'}</button>
   </div>
   <details>
    <summary>{es?'Detalles del error':'Error details'}</summary>
    <pre>{this.details()}</pre>
    <button className="outline" onClick={copy}>{copied?(es?'Copiado':'Copied'):(es?'Copiar detalles':'Copy details')}</button>
   </details>
  </section>
 }
}
