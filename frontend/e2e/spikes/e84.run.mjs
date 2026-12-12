// E84 (D230, proto01_rig 02): a shell's weights three ways — today's bone heat, heat with the visibility test, transfer from the fitted
// mannequin — on every character with a shell in the open project: the torso's share the upper arms pull (> 0.2 between the hips and the
// armpits), E36's triangles stretched past 2× (and squashed under ½) in a walk, a sit, a crouch and arms up, the bind's time; the upper arms'
// weight as a heat map and the arms raised, front-on, as pictures. CPU only (WebGL draws the pictures).
//   node e2e/spikes/e84.run.mjs <out> <port> <token>      (from frontend/; Vite on 1420, an orchestrator on <port> with the project open)
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
const [out, port, token] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text().slice(0, 300)) })
try {
  await page.goto(`http://127.0.0.1:1420/?token=${token}&port=${port}#bin`)
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 60_000 }); await new Promise((r) => setTimeout(r, 4000))
  if (process.env.E84_WAYS) await page.evaluate((w) => { window.__e84ways = w.split(',') }, process.env.E84_WAYS)
  const res = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js')
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js')
    const s = await import('/src/suites/story/storyStore.ts')
    await s.useStory.getState().loadProfiles()
    const { mannequin, POSES, JOINTS, applyPose } = await import('/src/suites/stage/builders.ts')
    const { bindProxy, sceneBind, stanceOf } = await import('/src/suites/stage/proxy.ts')
    const { makeDetailed } = await import('/src/suites/stage/detailed.ts')
    const { mannequinSource } = await import('/src/suites/stage/shellWeights.ts')
    const { api } = await import('/src/api/client.ts')
    const out = []
    for (const p of s.useStory.getState().profiles.filter((x) => x.cls === 'character')) {
      const v = p.versions.find((x) => x.id === p.current) ?? p.versions[0]
      if (!v?.shell_asset_id || !v.body || !v.body_points) continue
      const body = v.body, points = v.body_points, stance = stanceOf(points)
      const gltf = await new GLTFLoader().loadAsync(api.assetUrl(v.shell_asset_id))
      const row = { name: p.name, ways: {} }
      for (const way of (window.__e84ways ?? ['heat', 'visible', 'transfer', 'sleeves'])) {
        const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, stance, body)
        const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
        let source = null
        if (way === 'transfer' || way === 'sleeves') {
          const { mannequinClone } = await import('/src/suites/stage/motion/mannequins.ts')
          const { root, rig } = await mannequinClone(body.figure ?? 'female', new THREE.MeshBasicMaterial())
          const d = makeDetailed(root, rig, fig.joints.root.parent, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: body.hand_shape ?? null })
          d.follow(fig.joints, null); g.updateMatrixWorld(true)
          source = (segs) => mannequinSource(d.skinJoints(), segs)
        }
        const t0 = performance.now()
        const px = bindProxy(gltf.scene, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, { ...sceneBind(body, stance, points, fig.markers), weights: way, source })
        const ms = Math.round(performance.now() - t0)
        // the torso's share the upper arms pull, and the heat map's colours
        const arm = new Set(['r_shoulder', 'l_shoulder'].map((j) => JOINTS.indexOf(j)))
        const P = (j) => fig.joints[j].getWorldPosition(new THREE.Vector3())
        const rs = P('r_shoulder'), ls = P('l_shoulder'), hip = P('root'), half = Math.abs(rs.x - ls.x) / 2, cx = (rs.x + ls.x) / 2
        let torso = 0, pulled = 0
        const bind = px.meshes.map((m) => Float32Array.from(m.geometry.attributes.position.array))
        for (const m of px.meshes) {
          const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight
          const col = new Float32Array(pos.count * 3)
          for (let i = 0; i < pos.count; i++) {
            let a = 0; for (let k = 0; k < 4; k++) if (arm.has(si.getComponent(i, k))) a += sw.getComponent(i, k)
            col[i * 3] = 0.35 + 0.65 * a; col[i * 3 + 1] = 0.38 * (1 - a) + 0.1; col[i * 3 + 2] = 0.4 * (1 - a) + 0.1
            const x = pos.getX(i), y = pos.getY(i)
            if (Math.abs(x - cx) < half * 0.85 && y > hip.y && y < rs.y - 0.08) { torso++; if (a > 0.2) pulled++ }
          }
          m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
        }
        const shot = () => {
          const W = 300, H = 440, r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H, false); r.setClearColor(0x1d1e22, 1)
          const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.4)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(1, 2, 3); scene.add(dl)
          const mat = new THREE.MeshLambertMaterial({ vertexColors: true }); for (const m of px.meshes) { m.material = mat; scene.add(m) }
          const Hm = body.height_m * 1.4, cam = new THREE.OrthographicCamera(-Hm * W / H / 2, Hm * W / H / 2, Hm / 2, -Hm / 2, 0.01, 50)
          cam.position.set(cx, body.height_m * 0.56, 10); cam.lookAt(cx, body.height_m * 0.56, 0); r.render(scene, cam)
          const url = r.domElement.toDataURL('image/jpeg', 0.85); r.dispose(); return url
        }
        const views = { rest: shot() }
        const ARMS_UP = { j: { r_shoulder: [0, 0, -150], l_shoulder: [0, 0, 150] } }
        const stretch = {}
        for (const [name, pose] of [['walk', POSES.walk], ['sit', POSES.sit], ['crouch', POSES.crouch], ['arms_up', ARMS_UP]]) {
          applyPose(fig.joints, pose, undefined); g.updateMatrixWorld(true)
          let over = 0, under = 0, tri = 0
          const v3 = new THREE.Vector3(), a0 = new THREE.Vector3(), a1 = new THREE.Vector3()
          px.meshes.forEach((m, mi) => {
            m.skeleton.update()
            const pos = m.geometry.attributes.position, n = pos.count, posed = new Float32Array(n * 3), b0 = bind[mi]
            for (let i = 0; i < n; i++) { v3.fromBufferAttribute(pos, i); m.applyBoneTransform(i, v3); posed[i * 3] = v3.x; posed[i * 3 + 1] = v3.y; posed[i * 3 + 2] = v3.z }
            for (let t = 0; t + 2 < n; t += 3) {
              let hi = 0, lo = Infinity
              for (const [p1, q1] of [[t, t + 1], [t + 1, t + 2], [t + 2, t]]) {
                a0.fromArray(b0, p1 * 3); a1.fromArray(b0, q1 * 3); const L0 = a0.distanceTo(a1); if (L0 < 1e-6) continue
                a0.fromArray(posed, p1 * 3); a1.fromArray(posed, q1 * 3); const ratio = a0.distanceTo(a1) / L0; hi = Math.max(hi, ratio); lo = Math.min(lo, ratio)
              }
              tri++; if (hi > 2) over++; if (lo < 0.5) under++
            }
          })
          stretch[name] = { over2: +(over / Math.max(1, tri)).toFixed(4), under05: +(under / Math.max(1, tri)).toFixed(4) }
          if (name === 'arms_up' || name === 'walk' || name === 'sit') views[name] = shot()
        }
        row.ways[way] = { ms, torso, pulled, share: +(pulled / Math.max(1, torso)).toFixed(3), stretch, views }
        px.dispose()
      }
      out.push(row)
    }
    return out
  })
  const slim = res.map((r) => ({ name: r.name, ways: Object.fromEntries(Object.entries(r.ways).map(([k, w]) => [k, { ms: w.ms, share: w.share, stretch: w.stretch }])) }))
  for (const r of res) for (const [k, w] of Object.entries(r.ways)) for (const [vname, url] of Object.entries(w.views)) writeFileSync(`${out}/${r.name.replace(/\W+/g, '_')}_${k}_${vname}.jpg`, Buffer.from(url.split(',')[1], 'base64'))
  writeFileSync(`${out}/e84.json`, JSON.stringify(slim, null, 1))
  console.log(JSON.stringify(slim))
} finally { await browser.close() }
