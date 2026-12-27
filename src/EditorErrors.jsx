import {translator} from './locale.js'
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
  const {language,undo,browse,flush}=this.props,tr=translator(language)
  const then=action=>()=>{action();this.clear()}
  const reload=async()=>{
   try{await flush?.()}catch{}
   location.reload()
  }
  const copy=async()=>{
   try{await navigator.clipboard.writeText(this.details());this.setState({copied:true})}catch{}
  }
  return <section className="errorScreen" role="alert">
   <h2>{tr('This view stopped working')}</h2>
   <p>{flush?(tr('Your saved projects are intact and pending edits are still being saved.')):
    (tr('Reload Forma3D to continue.'))}</p>
   <div className="errorActions">
    <button className="primary" onClick={this.clear}>{tr('Try again')}</button>
    {undo&&<button className="outline" onClick={then(undo)}>{tr('Undo last edit')}</button>}
    {browse&&<button className="outline" onClick={then(browse)}>{tr('Browse projects')}</button>}
    <button className="outline" onClick={reload}>{tr('Reload Forma3D')}</button>
   </div>
   <details>
    <summary>{tr('Error details')}</summary>
    <pre>{this.details()}</pre>
    <button className="outline" onClick={copy}>{copied?(tr('Copied')):(tr('Copy details'))}</button>
   </details>
  </section>
 }
}
