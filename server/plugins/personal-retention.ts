import { YOUTUBE_CACHE_RETENTION_MS } from '../../app/lib/youtubeCache'
import { personalDb } from '../utils/personalYoutube'

export default defineNitroPlugin((nitro) => {
  if (!process.env.NET_ORIGIN || import.meta.prerender) return
  const purge = () => personalDb().prepare('DELETE FROM cache WHERE updated<=?').run(Date.now() - YOUTUBE_CACHE_RETENTION_MS)
  purge()
  const timer = setInterval(purge, 60_000)
  timer.unref()
  nitro.hooks.hook('close', () => {
    clearInterval(timer)
  })
})
