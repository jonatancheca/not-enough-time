import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, expect, it, vi } from 'vitest'
import { openPersonalDatabase, type Connection } from '../server/utils/personalDatabase'
import { personalDb, personalSnapshot } from '../server/utils/personalYoutube'

vi.mock('../server/utils/personalYoutube', () => ({ personalDb: vi.fn(), personalSnapshot: vi.fn() }))
vi.mock('node:http', async (original) => {
  const http = await original<typeof import('node:http')>()
  return { ...http, createServer: vi.fn(http.createServer) }
})
afterAll(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('continues cron after one profile fails and skips disconnected profiles', async () => {
  const db = openPersonalDatabase(':memory:')
  vi.mocked(personalDb).mockReturnValue(db)
  const add = db.prepare('INSERT INTO connection(profile, owner, generation, credential) VALUES(?,?,?,?)')
  for (const profile of ['a', 'b', 'c']) add.run(profile, profile, profile, profile === 'c' ? null : 'credential')
  vi.mocked(personalSnapshot).mockImplementation(async (connection: Connection) => {
    if (connection.profile === 'a') throw new Error('test failure')
    return {
      status: 'current', snapshot: { updatedAt: new Date().toISOString(), subscriptions: [], videos: [], failedChannelIds: [] }
    } as unknown as Awaited<ReturnType<typeof personalSnapshot>>
  })
  const id = 'net-cron-' + randomUUID()
  const socket = process.platform === 'win32' ? '//./pipe/' + id : join(tmpdir(), id)
  vi.stubEnv('NET_YOUTUBE_SYNC_SOCKET', socket)
  vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
  const plugin = (await import('../server/plugins/personal-cron')).default
  let close: () => Promise<void> = async () => {}
  try {
    const hooks = { hook: (_: string, fn: typeof close) => {
      close = fn
    } }
    await plugin({ hooks } as never)
    const server = vi.mocked(createServer).mock.results[0]!.value
    if (!server.listening) await once(server, 'listening')
    const call = request({ socketPath: socket, path: '/refresh', method: 'POST' })
    const response = once(call, 'response')
    call.end()
    const [received] = await response
    let body = ''
    for await (const chunk of received) body += chunk
    expect(received.statusCode).toBe(502)
    expect(body).toContain('a: Error')
    expect(body).toContain('b: ')
    expect(vi.mocked(personalSnapshot).mock.calls.map(([connection]) => connection.profile)).toEqual(['a', 'b'])
  } finally {
    await close()
    db.close()
  }
})
