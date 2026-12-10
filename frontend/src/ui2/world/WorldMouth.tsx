// FB5 (D222 FQ5, World first): World's Make, a character's mouth chart — the close-up and the nine shapes, each slot the picture picked into
// it from the version's Bin (its right-click: *Use in the mouth chart ›*). An empty shape's *Make in Edit* opens the close-up in Edit with
// the AI tab on Fill and the shape's words. The Frames bench's lip-sync pastes these mouths, or has a head made again following them.
import { X } from 'lucide-react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { useStory } from '../../suites/story/storyStore'
import { MOUTH } from './mouth'
import { useWorld } from './worldStore'

type Version = Profile['versions'][number]

export function MouthChart({ p, v }: { p: Profile; v: Version }) {
  const chart = (v.mouth ?? {}) as Record<string, string>
  const open = v.state === 'open'
  const done = MOUTH.filter((m) => chart[m.key]).length
  return (
    <div className="w-mouth" data-testid="world-mouth" data-done={done}>
      <h4 className="gen-sec-head"><span>Mouth chart</span><span className="hint"> · {done} of {MOUTH.length}</span><span className="spacer" />
        <Help text={`${p.name}'s mouth, shape by shape, for lip-sync frame by frame on the Frames bench. First the close-up: open the hero in Edit, crop to the head and Upscale it (detailed), Save beside it, then right-click the result › Use in the mouth chart › The mouth close-up. Then each shape: Make in Edit opens the close-up with Fill and the shape's words — select the mouth, Fill, Save beside it, and pick the result into its slot the same way. A shape that came out wrong: run it again, or change the words.`} /></h4>
      <div className="w-mouth-grid">
        {MOUTH.map((m) => {
          const id = chart[m.key]
          return (
            <div key={m.key} className={`w-mouth-slot${id ? ' set' : ''}`} data-slot={m.key}>
              {id ? <button type="button" className="w-mouth-pic" title={`${m.label}: show it in the Bin`} onClick={() => useWorld.getState().select(id)}><img src={api.thumbUrl(id, 256)} alt="" draggable={false} /></button>
                : <div className="w-mouth-pic empty">{m.key === 'closeup' ? 'none' : chart.closeup ? '' : 'needs the close-up'}</div>}
              <span className="w-mouth-label">{m.label}</span>
              {id && open && <button type="button" className="quiet" aria-label={`Clear ${m.label}`} title="Take it out of the chart (the picture stays in the Bin)" onClick={() => void useStory.getState().setMouth(m.key, null)}><X size={12} /></button>}
              {!id && m.key !== 'closeup' && chart.closeup && <CommandButton id={`world.mouth.make.${m.key}`} text label="Make in Edit" />}
            </div>
          )
        })}
      </div>
    </div>
  )
}
