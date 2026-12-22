export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxtjs/tailwindcss'],
  compatibilityDate: '2025-07-15',
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },
  devServer: { host: '127.0.0.1', port: 3070 },
  $development: {
    devtools: { enabled: process.env.NUXT_PUBLIC_USE_YOUTUBE_MOCK !== 'true' },
    runtimeConfig: { public: { personalServer: process.env.NUXT_PUBLIC_USE_YOUTUBE_MOCK !== 'true' } },
    devServerHandlers: [{
      route: '/',
      handler(event) {
        // Nitro forwards dev requests to a worker over IPC. Record the actual TCP peer before forwarding.
        event.node.req.headers['x-net-dev-peer'] = event.node.req.socket.remoteAddress ?? ''
      }
    }]
  },
  nitro: { prerender: { routes: ['/manifest.webmanifest', ...(process.argv.includes('generate') ? ['/configuracion/', '/videos/', '/shorts/', '/podcasts/', '/verticales/', '/canales-ocultos/', '/privacy/', '/terms/'] : [])] } },
  eslint: {
    config: {
      stylistic: true
    }
  },
  runtimeConfig: {
    public: {
      googleClientId: '',
      personalServer: false,
      useYoutubeMock: false
    }
  },
  app: {
    head: {
      htmlAttrs: {
        lang: 'es'
      },
      title: 'Not Enough Time',
      meta: [
        {
          name: 'description',
          content: 'Mide la carga de publicación de tus suscripciones de YouTube frente a tu capacidad diaria.'
        },
        {
          name: 'referrer',
          content: 'strict-origin-when-cross-origin'
        }
      ],
      script: [
        {
          src: 'https://accounts.google.com/gsi/client',
          async: true
        }
      ]
    }
  }
})
