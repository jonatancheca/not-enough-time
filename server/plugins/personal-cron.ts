import { cachedVerticalReference, getVerticalVideos } from '../../app/lib/verticalQueue'
import { createServer } from 'node:http'
import { readConnection } from '../utils/personalDatabase'
import { personalDb, personalSnapshot } from '../utils/personalYoutube'

export default defineNitroPlugin((nitro) => {
  const socket = process.env.NET_YOUTUBE_SYNC_SOCKET
  if (import.meta.prerender || !socket) return

  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    if (request.method !== 'POST' || request.url !== '/refresh') {
      response.writeHead(404).end()
      return
    }

    try {
      const db = personalDb()
      const connection = readConnection(db)
      if (!connection?.credential) {
        response.writeHead(409).end('Conecta YouTube desde la aplicación.\n')
        return
      }

      const state = await personalSnapshot(connection, true)
      const current = readConnection(db)
      if (current?.generation !== connection.generation || !current.credential) {
        response.writeHead(409).end('La conexión con YouTube ha cambiado. Comprueba la cuenta en la aplicación.\n')
        return
      }
      if (state.error || state.status !== 'current' || !state.snapshot) {
        response.writeHead(502).end(`Actualización incompleta: ${state.error?.message ?? state.status}\n`)
        return
      }

      const { updatedAt, subscriptions, videos } = state.snapshot
      const shorts = getVerticalVideos(videos, new Date())
      if (cachedVerticalReference(shorts) === undefined) {
        response.writeHead(502).end('Actualización incompleta: faltan los votos de Shorts.\n')
        return
      }
      response.end(`${updatedAt} canales=${subscriptions.length} vídeos=${videos.length} shorts=${shorts.length}\n`)
    } catch {
      response.writeHead(500).end('Error interno al actualizar YouTube.\n')
    }
  })

  server.listen({ path: socket })
  nitro.hooks.hook('close', () => new Promise<void>((resolve) => server.close(() => resolve())))
})
