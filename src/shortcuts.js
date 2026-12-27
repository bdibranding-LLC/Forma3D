// The one list of keyboard shortcuts, shown in the editor and tested against
// the guide in docs/keyboard.md.
export const shortcutGroups=[
 {en:'Anywhere',items:[
  {keys:['Ctrl+S'],en:'Save now'},
  {keys:['Ctrl+Z'],en:'Undo'},
  {keys:['Ctrl+Y','Ctrl+Shift+Z'],en:'Redo'},
  {keys:['Esc'],en:'Close a dialog, menu or expanded view'},
  {keys:['?'],en:'Show this list'},
  {keys:['Tab','Shift+Tab'],en:'Move to the next or previous control'}]},
 {en:'3D view, when it has focus',items:[
  {keys:['←','→','↑','↓'],en:'Orbit'},
  {keys:['Shift+←','Shift+→','Shift+↑','Shift+↓'],en:'Pan'},
  {keys:['+','-'],en:'Zoom in and out'}]},
 {en:'Scenes',items:[
  {keys:['Delete'],en:'Remove the selected item'},
  {keys:['Ctrl+D'],en:'Duplicate the selected item'}]},
 {en:'Project list',items:[
  {keys:['Enter'],en:'Open the project when the search leaves one'}]}]

// True for a plain "?" pressed outside a text field.
export function asksForShortcuts(event){
 if(event.key!=='?'||event.ctrlKey||event.metaKey||event.altKey||event.defaultPrevented)return false
 return !event.target?.closest?.('input,textarea,select,[contenteditable]')
}
