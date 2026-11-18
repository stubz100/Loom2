// D201: the Enhance words buttons beside a run form's words field (the logic and the commands: enhanceWords.ts).
import { Loader2, Sparkles, Undo2 } from 'lucide-react'
import { useSession } from '../store/session'
import { command, markUsed, runCommand, titleFor, whyTitle } from './commands'
import { enhancerFor, useEnhance, whyNot, type WordsTarget } from './enhanceWords'
import './enhanceWords.css'

/** The two small buttons beside a words field; shown only where the field's model has an enhancer. Each click names its field first
 *  (commands take no arguments, D90), then runs the command. */
export function EnhanceWordsButtons({ target }: { target: WordsTarget }) {
  const running = useEnhance((s) => !!s.running[target.key])
  const canUndo = useEnhance((s) => s.before[target.key] !== undefined)
  useSession((s) => s.capabilities)                                    // re-render when the tools' health changes
  if (!enhancerFor(target.modelId())) return null
  const enh = command('words.enhance'), undo = command('words.enhanceUndo')
  if (!enh || !undo) return null
  markUsed('words.enhance'); markUsed('words.enhanceUndo')
  const act = (id: string) => { useEnhance.getState().setTarget(target); runCommand(id) }
  const why = whyNot(target)
  const title = running ? 'enhancing the words…' : why ? `${titleFor(enh)} — ${why}` : `${titleFor(enh)} — ${enh.hint}`
  return (
    <span className="enhance-words" data-enhance={target.key}>
      <button type="button" className="cmd-btn" title={title} aria-label="Enhance words" disabled={why !== null} onClick={() => act('words.enhance')}>
        {running ? <Loader2 size={14} className="enhance-spin" /> : <Sparkles size={14} />}
      </button>
      {canUndo && <button type="button" className="cmd-btn" title={whyTitle(undo)} aria-label="Words before enhancing" onClick={() => act('words.enhanceUndo')}><Undo2 size={14} /></button>}
    </span>
  )
}
