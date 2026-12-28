// D278 (KY7): the pictures of a Clip from references node and the words that count them (`<Picture 1>` is the first, the model's own way).
// A picture moved or taken out renumbers the words, so a tag keeps meaning the picture it was written for. Pure: ClipReferences.tsx draws them;
// the node's other settings (frames, size, reference_size, steps, turbo_strength, seed) are drawn by the Inspector from their declarations.
export interface RefPicture { asset_id: string; name: string }
export interface RefClip { pictures: RefPicture[]; prompt_text: string }

export const tagOf = (n: number): string => `<Picture ${n}>`
const TAG = /<\s*picture\s+(\d+)\s*>/gi

/** Is picture `n` (from 1) called in the words? */
export const calls = (words: string, n: number): boolean => [...words.matchAll(TAG)].some((m) => Number(m[1]) === n)

/** The words with every tag renumbered; a tag of a picture that is gone becomes `gone` (its name) or goes. */
function retag(words: string, to: (n: number) => number | null, gone = ''): string {
  let cut = false
  const out = words.replace(TAG, (t, d: string) => { const n = to(Number(d)); if (n != null) return n === Number(d) ? t : tagOf(n); cut = cut || !gone; return gone })
  return cut ? out.replace(/ {2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').trim() : out
}

/** The node's props as the editor reads them. */
export function readClip(props: Record<string, unknown>): RefClip {
  const list = Array.isArray(props.pictures) ? props.pictures as Partial<RefPicture>[] : []
  return { pictures: list.map((p) => ({ asset_id: String(p.asset_id ?? ''), name: String(p.name ?? '') })), prompt_text: String(props.prompt_text ?? '') }
}

/** Pictures put at the end, up to the model's most; one already there is not added again. */
export function addPictures(c: RefClip, more: RefPicture[], max: number): RefClip {
  const have = new Set(c.pictures.map((p) => p.asset_id)), next = [...c.pictures]
  for (const p of more) if (!have.has(p.asset_id) && next.length < max) { have.add(p.asset_id); next.push(p) }
  return { ...c, pictures: next }
}

/** Picture `i` (from 0) one place up (-1) or down (1), its tags in the words with it. */
export function movePicture(c: RefClip, i: number, by: -1 | 1): RefClip {
  const j = i + by
  if (!c.pictures[i] || !c.pictures[j]) return c
  const pictures = [...c.pictures]; [pictures[i], pictures[j]] = [pictures[j], pictures[i]]
  return { pictures, prompt_text: retag(c.prompt_text, (n) => (n === i + 1 ? j + 1 : n === j + 1 ? i + 1 : n)) }
}

/** Picture `i` taken out: its tags become its name (or go), the later ones count down. */
export function removePicture(c: RefClip, i: number): RefClip {
  if (!c.pictures[i]) return c
  return { pictures: c.pictures.filter((_, k) => k !== i), prompt_text: retag(c.prompt_text, (n) => (n === i + 1 ? null : n > i + 1 ? n - 1 : n), c.pictures[i].name.trim()) }
}

export const namePicture = (c: RefClip, i: number, name: string): RefClip => ({ ...c, pictures: c.pictures.map((p, k) => (k === i ? { ...p, name: name.trim() } : p)) })

/** The words with picture `n`'s tag at the caret (blank: the end), spaced from its neighbours. */
export function putTag(words: string, n: number, caret?: number | null): string {
  const at = caret == null ? words.length : Math.max(0, Math.min(words.length, caret))
  const a = words.slice(0, at), b = words.slice(at)
  return `${a}${a && !/\s$/.test(a) ? ' ' : ''}${tagOf(n)}${b && !/^[\s,.;:!?]/.test(b) ? ' ' : ''}${b}`
}

export interface WorldPicture { label: string; asset_id: string; name: string; cls: string }
interface ProfileLike { name: string; cls: string; current: string; versions: { id: string; label: string; hero_asset_id?: string | null }[] }
/** World's people, props and places with a picture: each version that has one, the current first. */
export function worldPictures(profiles: readonly ProfileLike[]): WorldPicture[] {
  return profiles.flatMap((p) => [...p.versions].sort((a, b) => Number(b.id === p.current) - Number(a.id === p.current))
    .filter((v) => v.hero_asset_id).map((v, _i, all) => ({ label: all.length > 1 ? `${p.name} · ${v.label || v.id}` : p.name, asset_id: v.hero_asset_id!, name: p.name, cls: p.cls })))
}
