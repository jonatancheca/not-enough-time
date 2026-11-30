export default defineEventHandler((event) => {
  const base = useRuntimeConfig(event).app.baseURL
  setResponseHeader(event, 'Content-Type', 'application/manifest+json')
  return {
    id: base,
    name: 'Not Enough Time',
    short_name: 'Not Enough Time',
    lang: 'es',
    scope: base,
    start_url: `${base}verticales/`,
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#b91c1c',
    icons: [192, 512].map((size) => ({
      src: `${base}icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any maskable'
    }))
  }
})
