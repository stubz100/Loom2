// proto04_UI WF18 (WD0): one set of states, one mark and one word each, wherever a thing's state shows — Draft's stack, Story's shot level,
// Episode's outputs, World's readiness (✓ ○ –). Flow's chips and the storyboard's dots keep their places, these marks and words.
export type MarkState = 'done' | 'stale' | 'owed' | 'running' | 'waits' | 'none'

export const MARKS: Record<MarkState, { mark: string; word: string }> = {
  done: { mark: '✓', word: 'made' }, stale: { mark: '!', word: 'stale' }, owed: { mark: '○', word: 'not made' },
  running: { mark: '◐', word: 'making' }, waits: { mark: '…', word: 'waits' }, none: { mark: '–', word: 'none' },
}

/** The word of a state (an unknown one as it is). */
export const stateWord = (s: string): string => MARKS[s as MarkState]?.word ?? s
/** The mark of a state (an unknown one: the owed mark). */
export const stateMark = (s: string): string => (MARKS[s as MarkState] ?? MARKS.owed).mark
