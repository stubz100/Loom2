// proto05 wave 2, step 2f (D295): the form of *Count the people…*, its switch among the settings of the making, and the note on a picture
// that shows more people than its words name (counts.ts).
import { Users } from 'lucide-react'
import { showMenu } from '../frame/ContextMenu'
import { Help } from '../frame/Help'
import { RunForm } from '../frame/RunForm'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { useBoard } from './boardStore'
import { pictures } from './actions'
import { useCast } from './castStore'
import { countAfter, counted, countHow, countNow, noteMenu, setHow, useCounts, type CountHow } from './counts'
import { Head } from './RedoForm'
import { rows } from './rows'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'

const KEYS = ['words', 'most', 'least', 'threshold']
const WHY = 'A model now and then draws somebody twice. The figures in a picture are counted, and more of them than its words name is said on the picture. Nothing is changed or thrown away.'
function How() {
  const params = useSession((s) => s.capabilities?.params?.count); useCounts((s) => s.mine)
  return params ? <RunForm testId="count-settings" models={[]} model={null} onModel={() => undefined} {...rows<CountHow>(params, KEYS, countHow(), setHow)} /> : null
}

export function CountForm({ close }: { close: () => void }) {
  useWall((s) => s.picked); useBoard((s) => s.picked); useCast((s) => s.tiles); useCast((s) => s.pick); useStudio((s) => s.opened)
  const busy = useCounts((s) => s.busy), counts = useCounts((s) => s.counts), ids = pictures(), known = ids.filter((x) => counts[x])
  return (
    <div className="st-redo" data-testid="count-form">
      <Head title="Count the people" close={close} />
      <p className="st-facts">{ids.length ? (ids.length === 1 ? 'In the picked picture.' : `In ${ids.length} picked pictures.`) : 'Pick pictures first.'} <Help text={WHY} /></p>
      {known.length > 0 && <p className="st-facts" data-testid="counted">{known.length === 1 && ids.length === 1 ? `Counted: ${counted(counts[known[0]])}.` : `${known.length} of them are counted, ${known.filter((x) => counts[x].more).length} with more people than named.`}</p>}
      <How />
      <div className="st-row"><button type="button" className="primary" disabled={!ids.length || busy} title={ids.length ? undefined : 'pick pictures first'} onClick={() => void countNow(ids)}>Count in {ids.length === 1 ? 'one picture' : `${ids.length} pictures`} ▶</button></div>
      <Switch />
    </div>
  )
}
/** After each new picture, or not. */
function Switch() {
  const on = useGenerate((g) => !!g.panel.count_after)
  return <label className="chk"><input type="checkbox" checked={on} onChange={(e) => countAfter(e.target.checked)} /> count them in every new picture</label>
}
/** … the same among the settings of the making. */
export function CountSection() {
  const on = useGenerate((g) => !!g.panel.count_after)
  return <><div className="st-row"><Switch /><Help text={WHY} /></div>{on && <How />}</>
}

/** On a picture: more people than its words name. A click says what can be done. */
export function CountNote({ picture }: { picture: string }) {
  const c = useCounts((s) => s.counts[picture])
  return c?.more ? <button type="button" className="st-count" title={`${counted(c)} — click for more`} aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); showMenu(e, noteMenu(picture)) }} onDoubleClick={(e) => e.stopPropagation()}><Users size={11} /> {counted(c, true)}</button> : null
}
