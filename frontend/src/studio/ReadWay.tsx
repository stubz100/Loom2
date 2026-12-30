// proto05 wave 3, step 3b (D300): *Read from the picture*, one of the ways to begin a keyframe's clay. Reading is a job of a second or two, with
// every setting folded beside its button; what was read is drawn over the picture, with a number on everybody. Who each one is, and the
// camera, can be said before the clay is made.
import { useEffect, useState } from 'react'
import { api } from '../api/client'
import { Help } from '../frame/Help'
import { RunForm } from '../frame/RunForm'
import { useSession } from '../store/session'
import { boardAspect } from './studioCommands'
import { useBoard, type Keyframe } from './boardStore'
import { useCast } from './castStore'
import { Read, Way, within } from './ClayWays'
import { begin, useOwnClay } from './ownClay'
import { asSeen, characters, chosen, readCaps, readHow, readJob, readNow, setReadHow, useReadHow, type ReadHow } from './readPeople'
import { arrange, heightOf, lines, tiltOf, type PeopleRead } from './reading'
import { rows } from './rows'

const KEYS = ['lens_mm', 'words', 'most', 'threshold', 'hands']
function How() {
  const params = useSession((s) => s.capabilities?.params?.read)
  useReadHow((s) => s.mine)
  const now = readHow()
  return params ? <details className="st-more"><summary>How it is read</summary><RunForm testId="read-settings" models={readCaps()?.models ?? []} model={now.model_id} onModel={(model_id) => setReadHow({ model_id })} {...rows<ReadHow>(params, KEYS, now, setReadHow)} /></details> : null
}

type Who = Map<number, { member: string | null; version: string | null }>
/** The picture with everybody's bones over it, the numbers where their heads are. */
function Drawn({ picture, read, who, aspect }: { picture: string; read: PeopleRead; who: Who; aspect: number }) {
  const high = 100 / aspect, order = [...who.keys()].sort((a, b) => a - b)
  return <div className="st-read" style={{ aspectRatio: String(aspect) }} data-testid="read-picture"><img src={api.thumbUrl(picture, 1024)} alt="" draggable={false} />
    <svg viewBox={`0 0 100 ${high}`} aria-hidden>{order.map((n) => lines(read, n, aspect).map((l, i) => <polyline key={`${n}.${i}`} points={l.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * high).toFixed(2)}`).join(' ')} />))}</svg>
    {order.map((n, i) => { const top = lines(read, n, aspect)[0][0]; return top ? <b key={n} style={{ left: `${top[0] * 100}%`, top: `${top[1] * 100}%` }}>{i + 1}</b> : null })}</div>
}

export function ReadWay({ k }: { k: Keyframe }) {
  useCast((s) => s.view)
  const read = useCast((s) => (s.open?.picture === k.picture ? s.open.read : null)), p = useBoard((s) => s.view?.pictures[k.picture]), job = useSession((s) => readJob(s.jobs, k.picture)), busy = useReadHow((s) => s.busy), making = useOwnClay((s) => s.busy)
  const [said, setSaid] = useState<Record<number, string>>({}), [tilt, setTilt] = useState(''), [high, setHigh] = useState(''), [floor, setFloor] = useState(true), [all, setAll] = useState(false)
  useEffect(() => { setSaid({}); setTilt(''); setHigh(''); setAll(false) }, [read?.at])                                  // another reading: other numbers
  const live = job?.status === 'queued' || job?.status === 'running', aspect = p?.w && p.h ? p.w / p.h : 16 / 9
  const again = <><How /><div className="st-row"><button type="button" className={read ? '' : 'primary'} disabled={live || busy || !p?.w} onClick={() => void readNow(k.picture)}>{read ? 'Read it again ▶' : 'Read it ▶'}</button>
    {live && <span className="st-facts" role="status">{job!.status === 'running' ? 'reading …' : 'waits its turn'}</span>}{job?.status === 'failed' && <span className="st-facts bad" role="status">{job.error}</span>}</div></>
  const title = 'Read from the picture', help = 'Everybody in the picture is read as a body: their pose, where they stand and the camera it looks taken with. Things of the cast stand where their outline is. It takes a second or two; the first time about ten more.'
  if (!read) return <Way id="read" title={title} help={help}>{again}</Way>

  const seen = asSeen(read, k.picture, k.id), cast = characters()
  const as = (n: number) => said[n] ?? (seen.has(n) ? seen.get(n)!.member ?? 'somebody' : 'out')
  const who: Who = new Map(read.people.flatMap((_, n) => (as(n) === 'out' ? [] : [[n, as(n) === 'somebody' ? { member: null, version: null } : { member: as(n), version: seen.get(n)?.member === as(n) ? seen.get(n)!.version : null }] as const])))
  const list = read.people.map((_, n) => n), shown = list.filter((n) => all || seen.has(n) || who.has(n)), hidden = list.length - shown.length, order = [...who.keys()].sort((a, b) => a - b)
  const picked = [...who].map(([n, w]) => chosen(n, w.member, w.version)), down = within(tilt, -45, 80), up = within(high, 0.05, 50)
  const asTilt = picked.length ? tiltOf(read, picked) : 0, asHigh = picked.length ? heightOf(read, picked, down ?? asTilt) : 0
  return (
    <Way id="read" title={title} help={help} wide>
      <div className="st-read-both"><Drawn picture={k.picture} read={read} who={who} aspect={aspect} />
        <div className="st-begin-set">
          {shown.map((n) => <div className="kv" key={n} data-person={n}><label htmlFor={`st-read-${n}`}>{who.has(n) ? order.indexOf(n) + 1 : '–'}</label><select id={`st-read-${n}`} value={as(n)} onChange={(e) => setSaid({ ...said, [n]: e.target.value })}>
            {cast.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}<option value="somebody">Somebody else</option><option value="out">Leave out</option></select></div>)}
          {hidden > 0 && <button type="button" className="quiet" onClick={() => setAll(true)}>{hidden === 1 ? 'One more, very small' : `${hidden} more, very small`}</button>}
          <Read id="st-read-tilt" label="Looks down by" unit="°" value={tilt} read={String(asTilt)} min={-45} max={80} step={1} onChange={setTilt} /><Read id="st-read-high" label="Camera’s height" unit="m" value={high} read={String(asHigh)} min={0.05} max={50} step={0.1} onChange={setHigh} />
          <label className="chk"><input type="checkbox" checked={floor} onChange={(e) => setFloor(e.target.checked)} /> everybody stands on the floor <Help text="Off: whoever was read higher up, on a step or a box, stays up there." /></label>
          <p className="st-facts">{picked.length ? `Read with a ${read.lens_mm} mm lens.` : 'Pick at least one of them.'}</p>
          <div className="st-row"><button type="button" className="primary" disabled={!picked.length || making} onClick={() => void begin(arrange(read, picked, { tilt: down, height: up, floor }, k.framing, aspect, boardAspect()))}>Begin like this</button></div>
          {again}</div></div>
    </Way>)
}
