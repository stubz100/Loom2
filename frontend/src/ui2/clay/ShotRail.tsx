// RS4 (D197 Q4, proto02 01 §5.1): the shot rail across the top of Clay — the Flow's shots as a thin graph (shotRail.ts): each shot a small
// node with its number, its name and one state dot; a choice or a condition a small diamond where the story forks. A click opens the shot on
// the bench (in the mode last used); ＋ makes a new shot after the open one, with its scene.
import { useEffect } from 'react'
import { CommandButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import type { MenuItem } from '../../frame/commands'
import { useStory } from '../../suites/story/storyStore'
import { forShot } from '../shots/copyShots'
import { useRouteRows } from '../shots/scene'
import { useClay } from './clayStore'
import { railLayout, railState, type RailItem } from './railLayout'

const SHOT_W = 150, LOGIC_W = 22, GAP = 14, ROW_H = 28

const STATE_WORD = { none: 'no scene yet', scene: 'a scene', animatic: 'an animatic', processed: 'processed — a take in use', final: 'final' } as const

const MENU = (shotId?: string): MenuItem[] => [{ cmd: 'clay.shot.new' }, { cmd: 'shots.new.same' }, { sep: true },
  ...(shotId ? [{ cmd: 'shots.copy', on: forShot(shotId) }, { sep: true } as const] : []), { cmd: 'story.shot.delete' }]   // RS7d: Copy to other shots…

/** PO0 (D204): Post shows the same rail — `open` and `onPick` are its shot and its opener (Clay's bench by default). */
export function ShotRail({ open: shown, onPick, testId = 'clay-shot-rail' }: { open?: string | null; onPick?: (shotId: string) => void; testId?: string } = {}) {
  const flowGraph = useStory((s) => s.flowGraph)
  const flowNodes = useStory((s) => s.flowNodes)
  const shots = useStory((s) => s.shots)
  const onBench = useClay((s) => (s.rail === 'shot' ? s.from?.shot ?? null : null))
  const open = shown !== undefined ? shown : onBench
  const go = (id: string) => (onPick ? Promise.resolve(onPick(id)) : useClay.getState().openShot(id))
  const route = useRouteRows()
  useEffect(() => { const st = useStory.getState(); if (!st.flowGraph) void st.loadFlow(); if (!st.shotsLoaded) void st.loadShots() }, [])
  const lay = railLayout(flowGraph, flowNodes, shots)
  const row = new Map(route.map((r) => [r.shot.id, r]))
  const colW = Array.from({ length: lay.cols }, (_, c) => (lay.items.some((x) => x.col === c && x.kind === 'shot') ? SHOT_W : LOGIC_W))
  const colX = colW.reduce<number[]>((xs, _w, i) => [...xs, i ? xs[i - 1] + colW[i - 1] + GAP : 0], []).slice(0, lay.cols)
  const width = lay.cols ? colX[lay.cols - 1] + colW[lay.cols - 1] : 0
  const at = new Map(lay.items.map((x) => [x.id, x]))
  const box = (x: RailItem) => ({ x: colX[x.col], y: x.row * ROW_H, w: x.kind === 'shot' ? SHOT_W : LOGIC_W })
  const pick = (x: RailItem) => { if (x.shot) void go(x.shot.id) }
  return (
    <div className="c-shot-rail" data-testid={testId} onContextMenu={(e) => { if (e.target === e.currentTarget) showMenu(e, MENU()) }}>
      <div className="c-rail-graph" style={{ width, height: lay.rows * ROW_H }}>
        <svg className="c-rail-links" width={width} height={lay.rows * ROW_H} aria-hidden="true">
          {lay.links.map((l) => {
            const a = at.get(l.from), b = at.get(l.to)
            if (!a || !b) return null
            const p = box(a), q = box(b)
            const x0 = p.x + p.w, y0 = p.y + ROW_H / 2, x1 = q.x, y1 = q.y + ROW_H / 2
            const back = x1 <= x0
            const d = back ? `M${x0},${y0} C${x0 + 20},${y0 + ROW_H} ${x1 - 20},${y1 + ROW_H} ${x1},${y1}` : `M${x0},${y0} C${(x0 + x1) / 2},${y0} ${(x0 + x1) / 2},${y1} ${x1},${y1}`
            return <path key={`${l.from}>${l.to}`} d={d} />
          })}
        </svg>
        {lay.items.map((x) => {
          const b = box(x)
          if (x.kind === 'logic') return <i key={x.id} className="c-rail-logic" style={{ left: b.x + LOGIC_W / 2 - 5, top: b.y + ROW_H / 2 - 5 }} title={flowNodes[x.id]?.title || flowNodes[x.id]?.type} />
          const s = x.shot!, r = row.get(s.id)
          const v = s.versions.find((y) => y.id === s.current) ?? s.versions[0]
          const state = railState(v)
          const label = r?.label ?? (flowNodes[x.id]?.title || s.name)
          return (
            <button key={x.id} type="button" className={`c-rail-shot${open === s.id ? ' active' : ''}${x.loose ? ' loose' : ''}`} style={{ left: b.x, top: b.y + 2, width: SHOT_W }}
              data-id={s.id} data-state={state} title={`${r ? `${r.n} · ` : ''}${label} — ${STATE_WORD[state]}${x.loose ? ' · not on a route' : ''}`}
              onClick={() => pick(x)} onContextMenu={(e) => { e.stopPropagation(); void go(s.id).then(() => undefined); showMenu(e, MENU(s.id)) }}>
              <i className={`c-rail-dot ${state}`} aria-hidden="true" /><b>{r ? r.n : '·'}</b> <span>{label}</span>
            </button>
          )
        })}
      </div>
      <CommandButton id="clay.shot.new" text label="＋" />
    </div>
  )
}
