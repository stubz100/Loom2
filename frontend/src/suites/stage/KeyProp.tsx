// K7c (proto03 17 §2.3, 03 §10): a keyable property's key button — ◆ a key at the playhead (a click clears it), ◇ keyed elsewhere or not at
// all (a click keys the value shown here); its right-click offers Key it here, Clear key and Show in Curves. The property is one of
// propKeys.ts's declared ones; the commands act on the one last pressed (stageStore.propTarget).
import type { StageObject } from '../../api/types'
import { showMenu } from '../../frame/ContextMenu'
import { runCommand } from '../../frame/commands'
import { keyable, propKeysOf } from './propKeys'
import { st, useStage } from './stageStore'

export const propMenu = (id: string, path: string) => { st().setPropTarget({ id, path }); return [{ cmd: 'stage.prop.key' }, { cmd: 'stage.prop.clear' }, { cmd: 'stage.prop.curves' }] }

export function KeyProp({ o, path }: { o: StageObject; path: string }) {
  const keys = useStage((s) => (s.current ? propKeysOf(s.current)[o.id]?.[path] : undefined))
  const frame = useStage((s) => s.frame)
  const k = keyable(path), still = useStage((s) => s.current?.purpose === 'keyframe')                           // D300: a keyframe's arrangement does not move
  if (!k || still) return null
  const here = !!keys?.some((x) => x.frame === frame)
  const state = here ? 'here' : keys?.length ? 'keyed' : 'none'
  return (
    <button type="button" className={`key-prop ${state}`} data-key-prop={path} data-state={state}
      aria-label={here ? `Clear the key of ${k.label} at frame ${frame}` : `Key ${k.label} at frame ${frame}`}
      title={here ? `${k.label}: a key at this frame — click: clear it; right-click: more` : keys?.length ? `${k.label} is keyed (${keys.length} key${keys.length === 1 ? '' : 's'}) — click: key it at this frame too; right-click: more` : `Key ${k.label} at this frame — right-click: more`}
      onPointerDown={() => st().setPropTarget({ id: o.id, path })}
      onClick={() => { st().setPropTarget({ id: o.id, path }); runCommand(here ? 'stage.prop.clear' : 'stage.prop.key') }}
      onContextMenu={(e) => { e.preventDefault(); showMenu(e, propMenu(o.id, path)) }}>{here ? '◆' : '◇'}</button>
  )
}
