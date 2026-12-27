// A dialog that closes itself returns focus to the control that opened it.
// React removes most dialogs from the page while they are still open, and
// then the browser drops focus to the top of the page. Keyboard users would
// have to tab back from the start each time. This puts focus back.
export function returnDialogFocus(root=document){
 const openers=new WeakMap(),original=HTMLDialogElement.prototype.showModal
 if(original.returnsFocus)return
 HTMLDialogElement.prototype.showModal=function(){
  const opener=root.activeElement
  if(opener&&opener!==root.body)openers.set(this,opener)
  return original.apply(this,arguments)
 }
 HTMLDialogElement.prototype.showModal.returnsFocus=true
 new MutationObserver(records=>{
  for(const record of records)for(const node of record.removedNodes){
   if(node.nodeType!==1)continue
   const dialogs=node.matches('dialog')?[node]:node.querySelectorAll('dialog')
   for(const dialog of dialogs){
    const opener=openers.get(dialog)
    openers.delete(dialog)
    // Leave focus alone when something else has already taken it.
    if(opener?.isConnected&&(root.activeElement===root.body||!root.activeElement))opener.focus({preventScroll:true})
   }
  }
 }).observe(root.body,{childList:true,subtree:true})
}
