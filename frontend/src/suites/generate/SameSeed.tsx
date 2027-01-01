// D305: Qwen-Image 2.1 burns a picture that goes on from one it made with the same seed. Said beside the run, with the way out; nothing is refused.
/** 0 is the open picture, another number the basis picture as the words call it. */
export const whichSeed = (n: number[]): string => {
  const names = n.map((x) => (x ? `image ${x}` : 'the open picture')), last = names.pop()
  return names.length ? `${names.join(', ')} and ${last} have this seed` : `${last} has this seed`
}

type Layer = { visible?: boolean; recipe?: { model_id?: unknown; seed?: unknown } | null; children?: Layer[] }
/** Whether a layer that shows was made by this model with one of these seeds: the model sees it, for it goes on from the picture as it stands. */
export const layerHas = (layers: Layer[], model: string | null | undefined, seeds: number[]): boolean =>
  layers.some((l) => l.visible !== false && (l.children ? layerHas(l.children, model, seeds) : !!l.recipe && l.recipe.model_id === model && seeds.includes(Number(l.recipe.seed))))

export function SameSeed({ of, another, className = 'hint warn' }: { of?: number[] | null; another: (seed: number) => void; className?: string }) {
  if (!of?.length) return null
  return <span className={className} data-testid="same-seed" title="Made with the same seed and at the same size as a picture it goes on from, the new one burns with this model: edges and colours grow harder with every step. With another seed it stays clean.">
    {whichSeed(of)}, it would burn <button type="button" onClick={() => another(1 + Math.floor(Math.random() * (2 ** 31 - 1)))}>another seed</button></span>
}
