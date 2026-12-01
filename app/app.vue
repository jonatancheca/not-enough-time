<script setup lang="ts">
import iphoneScreens from '~~/shared/iphone-screens.json'
import { applyTheme, themeStorageKey, type ThemePreference } from '~/lib/themePreference'

const theme = useState<ThemePreference>('theme-preference', () => 'system')

const base = useRuntimeConfig().app.baseURL
const startupImages = iphoneScreens.flatMap(({ width, height, scale }) =>
  ['portrait', 'landscape'].map((orientation) => ({
    rel: 'apple-touch-startup-image' as const,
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
  script: [{
    key: 'initial-theme',
    innerHTML: `try{const t=localStorage.getItem(${JSON.stringify(themeStorageKey)});if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}`
  }],
  meta: [
    { name: 'color-scheme', content: 'light dark' },
    { name: 'theme-color', content: '#b91c1c' },
    { name: 'mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-capable', content: 'yes' },
    { name: 'apple-mobile-web-app-status-bar-style', content: 'default' }
  ]
})
function syncTheme(event: StorageEvent) {
  if (event.key === null || event.key === themeStorageKey) theme.value = applyTheme(event.newValue)
}

onMounted(() => {
  theme.value = applyTheme(document.documentElement.dataset.theme)
  window.addEventListener('storage', syncTheme)
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {
      // Native installation and online playback also work without a service worker.
    })
  }
})
onBeforeUnmount(() => window.removeEventListener('storage', syncTheme))
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtPage />
</template>
