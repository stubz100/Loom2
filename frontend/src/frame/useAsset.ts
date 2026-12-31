// One picture's record, asked for when it is shown; asked again when the server says it changed (a tag, the Trash).
import { useEffect, useState } from 'react'
import { http, unwrap } from '../api/client'
import type { Asset } from '../api/types'
import { onRecords } from '../store/records'

let n = 0
/** The one that was read last: the one before goes on standing there until this one is known. `gone`: called when there is none by that name. */
export function useLastAsset(id: string | null, gone?: () => void): Asset | null {
  const [a, setA] = useState<Asset | null>(null)
  useEffect(() => {
    if (!id) return
    let over = false
    const read = () => void unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } })).then((x) => { if (!over) setA(x as Asset) }).catch(() => { if (!over) { setA(null); gone?.() } })
    read()
    const off = onRecords(`asset.${n++}`, ['asset.updated', 'resync'], (f) => { if (f.type === 'resync' || (f.data as { id?: string }).id === id) read() })
    return () => { over = true; off() }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps -- what is done when it is gone belongs to the one that is asked for
  return a
}
/** Null while it is read. */
export function useAsset(id: string | null, gone?: () => void): Asset | null { const a = useLastAsset(id, gone); return a?.id === id ? a : null }
