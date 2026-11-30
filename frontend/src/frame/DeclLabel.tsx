// K1f (D210, proto03 11): a row's label and the ? behind it, from the field's declaration (/capabilities.params) — for the forms that keep
// their own controls (Make's model-aware fields, Clay's Still, the Angle sheet) but say nothing of their own about what a field is.
import type { ReactNode } from 'react'
import { Help } from './Help'
import { paramOf } from './params'
import { useSession } from '../store/session'

export function DeclLabel({ kind, k, as = 'label', children }: { kind: string; k: string; as?: 'label' | 'span'; children?: ReactNode }) {
  const d = paramOf(useSession((s) => s.capabilities?.params?.[kind]), k)
  const body = <>{d?.label ?? k}{d?.help ? <> <Help text={d.help} /></> : null}{children ? <> {children}</> : null}</>
  return as === 'span' ? <span data-decl-label={`${kind}.${k}`}>{body}</span> : <label data-decl-label={`${kind}.${k}`}>{body}</label>
}

/** The ? alone, where the row's own text already names the field (a checkbox's label). */
export function DeclHelp({ kind, k }: { kind: string; k: string }) {
  const d = paramOf(useSession((s) => s.capabilities?.params?.[kind]), k)
  return d?.help ? <> <Help text={d.help} /></> : null
}
