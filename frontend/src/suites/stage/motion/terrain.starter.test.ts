// D286, opt-in as retarget.starter.test: the starter set's own walks and runs over hills, dunes and terraces, measured.
// LOOM2_MOTION_STARTER=F:/loom2-models/motion npx vitest run src/suites/stage/motion/terrain.starter.test.ts --disableConsoleIntercept=true
import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { standAt } from '../ground'
import { retarget } from './retarget'
import { followGround } from './terrain'
import { fig, ground, keysOf, measure } from './terrain.testing'

const STARTER = process.env.LOOM2_MOTION_STARTER ?? '', file = `${STARTER}/quaternius-ual1/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb`
it.skipIf(!STARTER || !existsSync(file))("the starter set's walks and runs over hills, dunes and terraces", async () => {
  const b = readFileSync(file), ab = new ArrayBuffer(b.length); new Uint8Array(ab).set(b)
  const g = await new GLTFLoader().parseAsync(ab, '')
  for (const name of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Idle_Loop']) {
    const c = g.animations.find((x) => x.name === name)
    if (!c) { console.log('no', name); continue }
    const r = retarget(g.scene, c, { fps: 24, hip: 0.91 })
    let frames = r.frames; while (frames.length < 96) frames = [...frames, ...r.frames.slice(1)]
    for (const shape of ['hills', 'dunes', 'terraces'] as const) {
      const o = fig(), gs = [ground({ shape, strength: 1.5, size_m: 6, seed: 2, steps: 5 })]
      o.transform.pos = [1, standAt(gs, 1, -6).y, -6]
      const level = keysOf(frames, o), t = performance.now(), keys = followGround(o, level, gs, o), ms = performance.now() - t, m = measure(level, keys, gs, o.transform.pos[1])
      const turns = keys.map((k) => k.pose?.extra?.r_ankle?.[0] ?? 0)
      console.log(name.padEnd(14), shape.padEnd(9), `${keys.length} frames ${ms.toFixed(0)} ms · aside ${(m.aside * 100).toFixed(1)} cm · under ${(m.under * 100).toFixed(1)} · planted over ${(m.over * 100).toFixed(1)} · hips ${(m.jerk * 100).toFixed(1)} cm/frame² · ankle ${Math.min(...turns).toFixed(0)}…${Math.max(...turns).toFixed(0)}°`)
      expect(m.aside).toBeLessThan(0.02); expect(m.under).toBeLessThan(0.02)
    }
  }
}, 120000)
