// proto04_world PW4 (D276): a ground's heights taken — from a Bin picture's brightness, or from what stands on its place (engine.heightsUnder).
import { api } from '../../api/client'
import { useSession } from '../../store/session'
import { HEIGHTS_MAX, normalised } from './ground'
import { st } from './stageStore'
import { askPicture } from './surfacePick'

const N = HEIGHTS_MAX
export function groundFromPicture(id: string): void {
  const o = st().object(id)
  if (!o?.ground) return
  askPicture(`${o.name}'s heights`, (assetId) => void (async () => {
    const img = new Image()
    img.crossOrigin = 'anonymous'; img.src = api.assetUrl(assetId)
    await img.decode()
    const c = document.createElement('canvas'); c.width = c.height = N
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, N, N)
    const px = g.getImageData(0, 0, N, N).data
    const { heights } = normalised(Array.from({ length: N * N }, (_, i) => 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]), N)
    st().setGround(id, { shape: 'heights', n: N, heights, from_asset_id: assetId, from_name: 'a picture' }, 'heights from a picture')
  })().catch((e) => useSession.getState().toast(`The picture's heights: ${e}`, 'error')), 'its light parts are high, its dark ones low')
}

/** The ground laid on what stands on its place: its shape, its height in metres and where it lies. */
export function groundFromScene(id: string, which: 'highest' | 'lowest', read: (id: string, n: number, which: 'highest' | 'lowest') => (number | null)[] | null): void {
  const o = st().object(id), found = read(id, N, which)
  if (!o?.ground || !found) return
  const raw = which === 'highest' ? found.map((v) => v ?? 0) : found                                         // laid over things: the floor between them; under them: a gap takes its neighbour
  if (found.filter((v) => v !== null).length < N) { useSession.getState().toast("Nothing stands on the ground's place — move it, or make it as wide as what it should follow", 'info'); return }
  const { heights, low, range } = normalised(raw, N)
  const ground = { ...o.ground, shape: 'heights' as const, n: N, heights, strength: Math.min(500, +range.toFixed(3)), smooth: o.ground.smooth, invert: false, level_m: 0, level_soft_m: 0, from_asset_id: null, from_name: 'what stood there' }
  const [w, , d] = o.transform.scale, mid = heights[Math.floor(N / 2) * N + Math.floor(N / 2)] * range      // its middle is 0 in its own frame
  st().apply((x) => ({ ...x, objects: x.objects.map((q) => (q.id === id ? { ...q, ground, transform: { ...q.transform, pos: [q.transform.pos[0], +(low + mid).toFixed(3), q.transform.pos[2]], scale: [w, 1, d] } } : q)) }), 'heights from the scene')
}
