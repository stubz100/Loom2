// JF4 (proto03_rev 03; review J15, D217): World › Clay's pick for Properties — the bench's selection (the stage store's) or the skeleton
// screen's part, as a key in World's own store, so a new pick brings the Object tab forward even after Entity was clicked. Loaded with the
// bench and the skeleton screen (lazily, beside them in Clay's centre): World's own code does not pull the stage stores in.
import { useEffect } from 'react'
import { useStage } from '../../suites/stage/stageStore'
import { useUi } from '../../suites/stage/benchState'
import { benchPickKey, useWorld } from './worldStore'

export default function ClayPickReporter({ skeleton }: { skeleton: boolean }) {
  const bench = useStage((s) => benchPickKey(s))
  const u = useUi()
  const key = skeleton ? `skeleton:${u.part}:${u.row ?? ''}` : bench
  useEffect(() => { useWorld.setState({ clayPick: key }) }, [key])
  useEffect(() => () => useWorld.setState({ clayPick: '' }), [])
  return null
}
