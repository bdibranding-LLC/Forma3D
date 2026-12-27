import {translator} from './locale.js'
import {Modal} from './Panels'
import {usePreferences} from './preferences.jsx'
import {shortcutGroups} from './shortcuts.js'
import './shortcuts.css'

export default function Shortcuts({open}){
 const tr=translator(usePreferences().language)
 return <Modal title={tr('Keyboard shortcuts')} open={open}>
  <div className="shortcuts">{shortcutGroups.map(group=><table key={group.en}>
   <caption>{tr(group.en)}</caption>
   <tbody>{group.items.map(item=><tr key={item.en}>
    <th scope="row">{tr(item.en)}</th>
    <td>{item.keys.map(key=><kbd key={key}>{key}</kbd>)}</td>
   </tr>)}</tbody>
  </table>)}
  <p>{tr('On a Mac, use Cmd in place of Ctrl.')}</p></div>
 </Modal>
}
