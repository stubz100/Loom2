// proto05 (03 §2.3): the first row over an open picture — back, the one before and after, what it is, and of a keyframe the side that shows
// (D300: its picture, its clay, or both). What belongs to that side comes after it.
import type { ReactNode } from 'react'
import { CommandButton } from '../frame/CommandButton'
import { numberOf, useBoard } from './boardStore'
import { memberOf, useCast } from './castStore'
import { sideNow, useStudio } from './studioStore'

export function PictureHead({ children }: { children?: ReactNode }) {
  const opened = useStudio((s) => s.opened), from = useStudio((s) => s.from), side = useStudio(sideNow)
  useBoard((s) => s.view)
  const of = useCast((s) => (s.view && (opened?.basisOf ?? opened?.clayOf) ? memberOf((opened!.basisOf ?? opened!.clayOf)!.member)?.name ?? null : null)), n = opened?.keyframe ? numberOf(opened.keyframe) : 0
  return (
    <div className="st-over">
      <CommandButton id="studio.back" text label={from === 'board' ? 'Board' : from === 'cast' ? 'Cast' : from === 'shot' ? 'Shot' : 'Sketches'} />
      <CommandButton id="studio.previous" /><b>{n ? `Keyframe ${n}` : of ? (opened?.clayOf ? `${of}, ${opened.clayOf.label.toLowerCase()}` : `Basis of ${of}`) : 'Sketch'}</b><CommandButton id="studio.next" />
      {n > 0 && <div className="segmented st-side-switch" role="group" aria-label="what shows">{(['picture', 'clay', 'both'] as const).map((x) => <CommandButton key={x} id={`studio.side.${x}`} text active={side === x} />)}</div>}
      {children}
    </div>
  )
}
