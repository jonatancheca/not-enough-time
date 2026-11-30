<script setup lang="ts">
import iphoneScreens from '~~/shared/iphone-screens.json'

const base = useRuntimeConfig().app.baseURL
const startupImages = iphoneScreens.flatMap(({ width, height, scale }) =>
  ['portrait', 'landscape'].map((orientation) => ({
    rel: 'apple-touch-startup-image',
    href: `${base}iphone-startup/${width}x${height}@${scale}x-${orientation}.png`,
    media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: ${orientation})`
  }))
)
useHead({
  link: [
    { rel: 'icon', type: 'image/x-icon', href: `${base}favicon.ico?v=tv` },
    { rel: 'manifest', href: `${base}manifest.webmanifest`, crossorigin: 'use-credentials' },
    { rel: 'apple-touch-icon', href: `${base}icon-192.png` },
    ...startupImages
  ],
  meta: [
    { name: 'theme-color', content: '#b91c1c' },
    { name: 'mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-status-bar-style', content: 'default' }
  ]
})
onMounted(() => {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {
      // Native installation and online playback also work without a service worker.
    })
  }
})
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtPage />
</template>
