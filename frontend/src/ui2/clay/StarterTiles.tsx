// proto04_UI WF12: a shot with no draft shows its ways in as tiles — what each makes, what it needs (✓, or ✗ with the button that gets it),
// the GPU mark, a ▶ — instead of a sentence of buttons whose needs were only in tooltips. D260: *＋ Add a way ▾* lists the same starters on
// a draft that has nodes.
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { command, isEnabled, runCommand, type MenuItem } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { hasVoicedLine, ready, starterTiles } from './starters'
import { layeredState } from './clayCommands'
import { useFinals, useFinalsPoll } from '../../suites/stage/finalShot'

export function StarterTiles({ testId }: { testId: string }) {
  const v = useStory((s) => s.shotVersion())
  const voiced = useStory((s) => { const sh = s.shot(); return hasVoicedLine(sh?.owner_node ? s.flowNodes[sh.owner_node]?.lines : undefined) })
  useFinals((s) => s.finals); useFinals((s) => s.making)                     // D267: the Layered tile follows the shot's final shot
  useFinalsPoll(v?.stage_id ?? null)
  const references = useSession((s) => s.capabilities?.i2v?.references)
  if (!v) return <div className="w-empty" data-testid={testId}>Pick a shot</div>
  const tiles = starterTiles(v, voiced, layeredState(), references)
  return (
    <div className="d-starters" data-testid={testId}>
      <div className="d-starters-head">No draft yet — start it one of these ways</div>
      {tiles.map((t) => {
        const c = command(t.newCmd)
        const can = ready(t) && !!c && isEnabled(c)
        return (
          <div key={t.kind} className={`d-starter${can ? '' : ' blocked'}`} data-starter={t.kind}>
            <div className="d-starter-top"><b>{t.label}</b>{t.gpu && <span className="badge" title="runs on the GPU">GPU</span>}
              <button type="button" className="d-starter-go" disabled={!can} title={c?.hint ?? t.makes} aria-label={`Start the draft: ${t.label}`} onClick={() => runCommand(t.newCmd)}>▶</button></div>
            <div className="d-starter-makes">{t.makes}</div>
            {t.needs.length > 0 && <div className="d-starter-needs">{t.needs.map((n) => (
              <span key={n.label} className={`d-need ${n.ok ? 'ok' : 'no'}`} data-need={n.label}>{n.ok ? '✓' : '✗'} {n.label}
                {!n.ok && n.fix && <> — <CommandButton id={n.fix.cmd} text label={n.fix.label} className="link" /></>}</span>))}</div>}
          </div>
        )
      })}
    </div>
  )
}

/** D260: the starters beside a draft that has nodes — the ones whose needs are met enabled, the others saying what they lack. */
export function AddWayButton() {
  const v = useStory((s) => s.shotVersion())
  const voiced = useStory((s) => { const sh = s.shot(); return hasVoicedLine(sh?.owner_node ? s.flowNodes[sh.owner_node]?.lines : undefined) })
  if (!v?.draft_graph_id || v.state !== 'open') return null
  const items = (): MenuItem[] => starterTiles(v, voiced, layeredState(), useSession.getState().capabilities?.i2v?.references).filter((t) => t.kind !== 'empty').map((t): MenuItem => {
    const missing = t.needs.filter((n) => !n.ok).map((n) => n.label)
    return missing.length ? { label: `${t.label} — needs ${missing.join(' and ')}`, run: () => undefined, disabled: true } : { cmd: t.addCmd }
  })
  return <MenuButton label="＋ Add a way" items={items} text />
}
