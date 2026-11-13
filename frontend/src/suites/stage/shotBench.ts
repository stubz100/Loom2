// RS4 (D197, proto02 01 §5.5; PG11, PG17): Process and Final mounted under Clay's shot header — the header names the shot and its version, so
// the Shot section (ShotStepper.ShotHead) shows the steps only: no stage picker (it opened any stage, whatever the shot), no For chip, no
// recipe template select. Its own module: a component file exports components only (fast refresh).
import { createContext } from 'react'

export const OnShotBench = createContext(false)
