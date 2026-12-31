// D245 (WG1, proto04_keys 06 §3): the words of each gap between a clip's pictures — the gaps read from the node's pictures (the start, each
// picture held at a frame, the clip's end) and the words joined as the server joins them (nodegraph/kinds.py `join_gap_words`), so the
// line the page shows is the line the model reads (T8).
import type { GraphNode } from '../../api/types'

/** The node's gaps: from the start (0) through each picture held at a frame to its last frame. D250 (KY4a): a clip fed by keys holds what
 *  its plan says (`held`, the keys merged with any picture wired to a frame); else its `key:<frame>` inputs. */
export function gapsOf(node: Pick<GraphNode, 'inputs'>, frames: number, planned?: readonly number[] | null): [number, number][] {
  const own = planned ?? Object.keys(node.inputs ?? {}).filter((k) => k.startsWith('key:')).map((k) => Number(k.slice(4)))
  const held = [...new Set(own)].filter((f) => Number.isFinite(f) && f > 0 && f < frames).sort((a, b) => a - b)
  const end = Math.max(1, frames - 1)
  const at = held[held.length - 1] === end ? [0, ...held] : [0, ...held, end]            // a picture on the last frame ends the clip: no gap after it
  return at.slice(1).map((b, i) => [at[i], b])
}

/** The clip's words and each gap's line, joined: "First, …", "Then, …", the last of three or more "Finally, …". */
export function joinGapWords(prompt: string, words: readonly (string | null | undefined)[]): string {
  const lines = words.map((w) => (w ?? '').trim().replace(/\.+$/, '').trim()).filter(Boolean)
  if (!lines.length) return prompt
  const said = lines.map((w, i) => {
    if (lines.length === 1) return `${w[0].toUpperCase()}${w.slice(1)}.`
    const lead = i === 0 ? 'First' : i === lines.length - 1 && lines.length > 2 ? 'Finally' : 'Then'
    return `${lead}, ${w[0].toLowerCase()}${w.slice(1)}.`
  })
  const base = (prompt ?? '').trim()
  return `${/[\p{L}\p{N}]$/u.test(base) ? `${base}.` : base} ${said.join(' ')}`.trim()             // words without a stop would run into the first line
}
