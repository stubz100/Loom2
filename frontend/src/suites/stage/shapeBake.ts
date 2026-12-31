// D283: a picture cast from a camera and baked along a shape — a block's face, a ground's hills, a 3D model — in the bake's own layout (each
// texel knows its place in the world). What the picture does not reach keeps what the thing shows (its colour, its tiled picture, an earlier
// cast, a model's texture), takes a colour, or stays clear (a paint's hole). Hidden parts are read from what the camera sees of `occluders`.
import * as THREE from 'three'
import { toBlob } from './passes'
import { sourceCamera, type SourceCam } from './setOverlay'
import type { ShapePart } from './shapeParts'

export type Reach = 'seen' | 'facing' | 'all'
/** One cast of a bake: the picture, its camera, what it reaches, and what may hide a part from it (geometries in the world). */
export interface Cast { picture: TexImageSource & { width: number; height: number }; cam: SourceCam; reach: Reach; angle: number; occluders: THREE.BufferGeometry[] }
export interface ShapeBaked { texture: Blob; reached: number }

const FLAT = 'attribute vec2 uvTo; attribute vec2 uvFrom; varying vec3 vWorld; varying vec3 vNormal; varying vec2 vFrom; varying vec3 vCol; void main() { vWorld = position; vNormal = normal; vFrom = uvFrom; ' +
  '\n#ifdef USE_COLOR\nvCol = color.rgb;\n#else\nvCol = vec3(1.0);\n#endif\n gl_Position = vec4(uvTo * 2.0 - 1.0, 0.0, 1.0); }'
const BASE = 'uniform sampler2D map; uniform float hasMap; uniform mat3 mapMatrix; uniform vec3 colour; uniform float clear; varying vec2 vFrom; varying vec3 vCol; ' +
  'vec3 shown(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); } ' +
  'void main() { if (clear > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.25); return; } vec3 c = colour * vCol; if (hasMap > 0.5) c *= texture2D(map, (mapMatrix * vec3(vFrom, 1.0)).xy).rgb; gl_FragColor = vec4(shown(c), 0.75); }'
// a cast's texel: alpha 1 (what is under it is 0.75, a hole 0.25, no triangle 0)
const CAST = 'uniform sampler2D plate; uniform sampler2D depth; uniform mat4 projVP; uniform vec3 projPos; uniform float reach; uniform float minCos; uniform float pxRad; uniform float hole; varying vec3 vWorld; varying vec3 vNormal; ' +
  'float hid(vec2 q, float at) { vec4 n = texture2D(depth, q); return n.g > 0.5 && at > n.r ? 1.0 : 0.0; } ' +
  'void main() { vec4 c = projVP * vec4(vWorld, 1.0); if (c.w <= 0.0) discard; vec2 p = c.xy / c.w * 0.5 + 0.5, dx = dFdx(p), dy = dFdy(p), rim = abs(dx) + abs(dy); if (p.x < -rim.x || p.x > 1.0 + rim.x || p.y < -rim.y || p.y > 1.0 + rim.y) discard; p = clamp(p, 0.0, 1.0); ' +   // one texel past the frame: seen from its own camera a cast leaves no ragged line along it
  'if (reach < 1.5) { vec3 d = projPos - vWorld; float l = length(d), f = dot(normalize(vNormal), d / l); if (f <= minCos) discard; ' +
  'if (reach < 0.5) { float t = sqrt(max(0.0, 1.0 - f * f)) / max(f, 0.05), at = c.w - (0.003 * c.w + 0.004 + 3.0 * c.w * pxRad * t); ' +
  'if (min(min(hid(p, at), min(hid(p + dx, at), hid(p - dx, at))), min(hid(p + dy, at), hid(p - dy, at))) > 0.5) discard; } } ' +   // hidden with the texels beside it: no hairline of what was there along an edge
  'vec4 q = texture2D(plate, p); if (q.a < (hole > 0.5 ? 0.5 : 0.004)) discard; gl_FragColor = hole > 0.5 ? vec4(q.rgb, 1.0) : q; }'   // a cut-out's clear parts take nothing, its soft edge mixes
const SCREEN = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }'
// the texels just outside a triangle take their neighbour's, so the filter reads no gap at a patch's or an island's edge
const GROW = 'uniform sampler2D from; uniform vec2 one; varying vec2 vUv; void main() { vec4 c = texture2D(from, vUv); if (c.a > 0.1) { gl_FragColor = c; return; } vec4 s = vec4(0.0); float n = 0.0; ' +
  'for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 q = texture2D(from, vUv + vec2(float(x), float(y)) * one); if (q.a > 0.1) { s += vec4(q.rgb, 0.75); n += 1.0; } } gl_FragColor = n > 0.0 ? s / n : c; }'
const OUT = 'uniform sampler2D from; uniform float clear; uniform float share; varying vec2 vUv; void main() { vec4 c = texture2D(from, vUv); ' +
  'if (share > 0.5) { gl_FragColor = vec4(step(0.9, c.a), step(0.1, c.a), 0.0, 1.0); return; } float a = clear > 0.5 ? step(0.5, c.a) : 1.0; gl_FragColor = vec4(c.rgb * a, a); }'

const DEPTH_SIDE = 2048, GROWN = 6, SHARE_SIDE = 256
const plain = (x: THREE.Texture) => { x.colorSpace = THREE.NoColorSpace; x.generateMipmaps = false; x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true; return x }

/** The share of a model's own layout that more than one of its triangles lies on (0–1). */
export function sharedShare(geometries: THREE.BufferGeometry[], layout: string): number {
  const r = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: true }), N = 1024
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'attribute vec2 uvTo; void main() { gl_Position = vec4(uvTo * 2.0 - 1.0, 0.0, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(0.25, 0.0, 0.0, 0.25); }' })
  const target = new THREE.WebGLRenderTarget(N, N), scene = new THREE.Scene(), made: THREE.BufferGeometry[] = []
  try {
    for (const g of geometries) { const x = new THREE.BufferGeometry(); x.setAttribute('position', g.getAttribute('position')); x.setAttribute('uvTo', g.getAttribute(layout)); if (g.index) x.setIndex(g.index); made.push(x); const m = new THREE.Mesh(x, mat); m.frustumCulled = false; scene.add(m) }
    r.setRenderTarget(target); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, new THREE.Camera())
    const buf = new Uint8Array(N * N * 4)
    r.readRenderTargetPixels(target, 0, 0, N, N, buf)
    let on = 0, twice = 0
    for (let i = 0; i < buf.length; i += 4) { if (buf[i] > 30) on++; if (buf[i] > 90) twice++ }
    return on ? twice / on : 0
  } finally { made.forEach((g) => g.dispose()); mat.dispose(); target.dispose(); r.dispose(); r.forceContextLoss() }
}

/** The casts baked one over the other onto the parts, `px` pixels: the picture and the share of the thing the last cast reached. `under`: what
 *  stays where none reaches — `keep` what the parts show, a colour, or `clear`. `grow`: the edges filled outwards (a model's islands). */
export async function bakeShape(parts: ShapePart[], casts: Cast[], px: [number, number], under: 'keep' | 'clear' | { colour: string }, grow: boolean): Promise<ShapeBaked> {
  const r = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: true }), [W, H] = px
  r.setPixelRatio(1); r.autoClear = false
  const free: { dispose: () => void }[] = [], own = <T extends { dispose: () => void }>(x: T): T => { free.push(x); return x }
  const eye = new THREE.Camera(), none = own(new THREE.Texture())
  const target = () => own(new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }))
  let a = target(), b = target()
  const flat = (material: THREE.Material | ((p: ShapePart) => THREE.Material)) => {
    const s = new THREE.Scene()
    for (const p of parts) { const m = new THREE.Mesh(p.geometry, typeof material === 'function' ? material(p) : material); m.frustumCulled = false; s.add(m) }
    return s
  }
  const quad = own(new THREE.PlaneGeometry(1, 1)), screen = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => {
    const s = new THREE.Scene(), m = new THREE.Mesh(quad, own(new THREE.ShaderMaterial({ uniforms, vertexShader: SCREEN, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending })))
    m.frustumCulled = false; s.add(m); return s
  }
  const shader = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}) => own(new THREE.ShaderMaterial({ uniforms, vertexShader: FLAT, fragmentShader, side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...more }))
  // over what is there by the picture's own alpha; the bake's alpha (what was reached) the higher of the two
  const over: THREE.ShaderMaterialParameters = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation }
  const share = () => {
    const t = own(new THREE.WebGLRenderTarget(SHARE_SIDE, SHARE_SIDE, { depthBuffer: false })), buf = new Uint8Array(SHARE_SIDE * SHARE_SIDE * 4)
    r.setRenderTarget(t); r.clear(); r.render(screen(OUT, { from: { value: a.texture }, clear: { value: 0 }, share: { value: 1 } }), eye)
    r.readRenderTargetPixels(t, 0, 0, SHARE_SIDE, SHARE_SIDE, buf)
    let on = 0, all = 0
    for (let i = 0; i < buf.length; i += 4) { if (buf[i] > 127) on++; if (buf[i + 1] > 127) all++ }
    return all ? on / all : 0
  }
  try {
    r.setClearColor(0x000000, 0)
    r.setRenderTarget(a); r.clear()
    r.render(flat((p) => {
      const map = under === 'keep' && p.map ? own(p.map.clone()) : null                              // a copy of its own: the viewport's stays the viewport's
      if (map) { map.needsUpdate = true; map.updateMatrix() }
      return shader({ map: { value: map ?? none }, hasMap: { value: map ? 1 : 0 }, mapMatrix: { value: map?.matrix ?? new THREE.Matrix3() }, clear: { value: under === 'clear' ? 1 : 0 },
        colour: { value: typeof under === 'object' ? new THREE.Color(under.colour) : p.colour } }, BASE, { vertexColors: under === 'keep' && !!p.geometry.getAttribute('color') })
    }), eye)
    let reached = 0
    for (const c of casts) {
      const aspect = c.picture.width / c.picture.height, pc = sourceCamera(c.cam, aspect), dw = aspect >= 1 ? DEPTH_SIDE : Math.round(DEPTH_SIDE * aspect), dh = aspect >= 1 ? Math.round(DEPTH_SIDE / aspect) : DEPTH_SIDE
      const depth = own(new THREE.WebGLRenderTarget(c.reach === 'seen' ? dw : 1, c.reach === 'seen' ? dh : 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
      if (c.reach === 'seen') {
        const s = new THREE.Scene(), mat = own(new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying float d; void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); d = gl_Position.w; }',
          fragmentShader: 'varying float d; void main() { gl_FragColor = vec4(d, 1.0, 0.0, 1.0); }' }))
        for (const g of c.occluders) { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; s.add(m) }
        r.setRenderTarget(depth); r.clear(); r.render(s, pc)
      }
      const plate = own(plain(new THREE.Texture(c.picture as HTMLImageElement)))
      r.setRenderTarget(a)
      if (casts.length > 1) r.render(screen('uniform sampler2D from; varying vec2 vUv; void main() { vec4 c = texture2D(from, vUv); gl_FragColor = vec4(c.rgb, c.a > 0.9 ? 0.8 : c.a); }', { from: { value: copy(r, a, b).texture } }), eye)   // only the last cast's own reach is counted
      r.setRenderTarget(a)
      r.render(flat(shader({ plate: { value: plate }, depth: { value: depth.texture }, projVP: { value: new THREE.Matrix4().multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse) }, projPos: { value: pc.position.clone() },
        reach: { value: c.reach === 'seen' ? 0 : c.reach === 'facing' ? 1 : 2 }, minCos: { value: Math.cos(THREE.MathUtils.degToRad(c.angle)) }, pxRad: { value: (2 * Math.tan(THREE.MathUtils.degToRad(pc.fov) / 2) * aspect) / dw }, hole: { value: under === 'clear' ? 1 : 0 } }, CAST, over)), eye)
      reached = share()
    }
    if (grow) for (let i = 0; i < GROWN; i++) {
      r.setRenderTarget(b); r.clear(); r.render(screen(GROW, { from: { value: a.texture }, one: { value: new THREE.Vector2(1 / W, 1 / H) } }), eye); [a, b] = [b, a]
    }
    r.setRenderTarget(null); r.setSize(W, H, false); r.clear()
    r.render(screen(OUT, { from: { value: a.texture }, clear: { value: under === 'clear' ? 1 : 0 }, share: { value: 0 } }), eye)
    return { texture: await toBlob(r.domElement), reached }
  } finally { for (const x of free) x.dispose(); r.dispose(); r.forceContextLoss() }
}

/** `from` as it is now, in `to` (a target cannot be read while it is drawn into). */
function copy(r: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  const g = new THREE.PlaneGeometry(1, 1), m = new THREE.ShaderMaterial({ uniforms: { from: { value: from.texture } }, vertexShader: SCREEN, fragmentShader: 'uniform sampler2D from; varying vec2 vUv; void main() { gl_FragColor = texture2D(from, vUv); }', depthTest: false, depthWrite: false, blending: THREE.NoBlending })
  const s = new THREE.Scene(), q = new THREE.Mesh(g, m); q.frustumCulled = false; s.add(q)
  r.setRenderTarget(to); r.clear(); r.render(s, new THREE.Camera())
  g.dispose(); m.dispose()
  return to
}
