import { YOUTUBE_CACHE_RETENTION_MS } from '../../app/lib/youtubeCache'
import { preparePersonalStorage } from '../utils/personalStorage'
import { personalDb } from '../utils/personalYoutube'

export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender) return
  const local = isPersonalDevelopment()
  if (!process.env.NET_ORIGIN && !local) return
  if (local && !process.env.NET_ORIGIN?.startsWith('https:')) preparePersonalStorage()
  const purge = () => {
    const cutoff = Date.now() - YOUTUBE_CACHE_RETENTION_MS
    personalDb().prepare('DELETE FROM cache WHERE updated<=?').run(cutoff)
    personalDb().prepare('DELETE FROM video_catalog_cache WHERE updated<=?').run(cutoff)
  }
  purge()
  const timer = setInterval(purge, 60_000)
  timer.unref()
  nitro.hooks.hook('close', () => {
    clearInterval(timer)
  })
})
