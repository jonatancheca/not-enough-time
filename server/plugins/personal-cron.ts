import { createServer } from 'node:http'
import { connectedProfiles, readConnection } from '../utils/personalDatabase'
import { personalDb, personalSnapshot } from '../utils/personalYoutube'
import { youtubeCronResult } from '../utils/youtubeCronResult'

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
      const connections = connectedProfiles(db)
      if (!connections.length) {
        response.writeHead(409).end('Conecta YouTube desde la aplicación.\n')
        return
      }

      const messages: string[] = []
      let status = 200
      for (const connection of connections) {
        try {
          const state = await personalSnapshot(connection, true)
          const current = readConnection(db, connection.profile)
          const result = current?.generation === connection.generation && current.credential
            ? youtubeCronResult(state, new Date())
            : { statusCode: 409, message: 'La conexión con YouTube ha cambiado.' }
          status = Math.max(status, result.statusCode)
          messages.push(`${connection.profile}: ${result.message}`)
        } catch {
          status = 502
          messages.push(`${connection.profile}: Error al actualizar YouTube.`)
        }
      }
      response.writeHead(status).end(messages.join('\n') + '\n')
    } catch {
      response.writeHead(500).end('Error interno al actualizar YouTube.\n')
    }
  })

  server.listen({ path: socket })
  nitro.hooks.hook('close', () => new Promise<void>((resolve) => server.close(() => resolve())))
})
