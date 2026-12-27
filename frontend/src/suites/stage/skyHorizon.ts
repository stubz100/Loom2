// D281: a wide sky's horizon as its picture shows it — read by the server from its lightness, no model; null where it shows none.
import { http, unwrap } from '../../api/client'

export const readHorizon = async (assetId: string): Promise<number | null> =>
  (await unwrap(http.GET('/story/skies/{asset_id}/horizon', { params: { path: { asset_id: assetId } } }))).horizon
