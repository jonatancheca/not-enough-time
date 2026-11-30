<script setup lang="ts">
const base = useRuntimeConfig().app.baseURL
useHead({
  link: [
    { rel: 'icon', type: 'image/x-icon', href: `${base}favicon.ico?v=tv` },
    { rel: 'manifest', href: `${base}manifest.webmanifest` }
  ],
  meta: [{ name: 'theme-color', content: '#b91c1c' }]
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
