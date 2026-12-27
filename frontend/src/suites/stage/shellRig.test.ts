// D280: two changes to a shell rig close together are both kept (each on the latest revision), and a refused one does not block the next.
import { beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ rig: { revision: 0, method: 'sleeves', smooth: 0 } as Record<string, unknown>, refused: 0, elsewhere: false }))
vi.mock('../../api/client', () => ({
  unwrap: (p: Promise<unknown>) => p,
  http: {
    GET: async () => { await new Promise((r) => setTimeout(r, 1)); return { ...server.rig } },
    PUT: async (_: string, o: { body: Record<string, unknown> }) => {
      await new Promise((r) => setTimeout(r, 5))
      if (server.elsewhere) { server.elsewhere = false; server.rig.revision = Number(server.rig.revision) + 1 }
      if (o.body.revision !== server.rig.revision) { server.refused++; throw new Error('at another revision') }
      server.rig = { ...o.body, revision: Number(server.rig.revision) + 1 }
      return { ...server.rig }
    },
  },
}))
import { changeShellRig } from './shellRig'

let n = 0
beforeEach(() => { server.rig = { revision: 0, method: 'sleeves', smooth: 0 }; server.refused = 0; server.elsewhere = false; n++ })

it('keeps both of two changes made at once', async () => {
  await Promise.all([changeShellRig(`p${n}`, 'v1', () => ({ method: 'heat' })), changeShellRig(`p${n}`, 'v1', () => ({ smooth: 5 }))])
  expect(server.rig).toMatchObject({ method: 'heat', smooth: 5, revision: 2 })
  expect(server.refused).toBe(0)
})
it('writes nothing for no change', async () => {
  await changeShellRig(`p${n}`, 'v1', (cur) => (cur.method === 'sleeves' ? null : { method: 'sleeves' }))
  expect(server.rig.revision).toBe(0)
})
it('says a refused change, and the next reads the rig again', async () => {
  server.elsewhere = true
  await expect(changeShellRig(`p${n}`, 'v1', () => ({ method: 'heat' }))).rejects.toThrow('another revision')
  await changeShellRig(`p${n}`, 'v1', () => ({ smooth: 5 }))
  expect(server.rig).toMatchObject({ method: 'sleeves', smooth: 5 })
})
