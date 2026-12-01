import { productionAccessConfig } from '../utils/personalAccessConfig'

export default defineNitroPlugin(() => {
  if (import.meta.prerender || import.meta.dev) return
  if (String(useRuntimeConfig().public.personalServer) === 'true'
    || process.env.NET_ORIGIN || process.env.NET_ACCESS_ISSUER || process.env.NET_ACCESS_AUD || process.env.NET_YOUTUBE_SYNC_SOCKET) {
    productionAccessConfig()
  }
})
