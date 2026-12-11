<script setup lang="ts">
import iphoneScreens from '~~/shared/iphone-screens.json'
import { applyTheme, themeStorageKey, type ThemePreference } from '~/lib/themePreference'
import { personalAccessNeedsLogin, personalAccessNotice, renewPersonalAccess } from '~/lib/personalAccess'
import { waitForPersonalSaves } from '~/composables/usePersonalWatchload'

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
async function renewSession() {
  await waitForPersonalSaves()
  renewPersonalAccess()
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
  <div class="pointer-events-none fixed inset-x-2 top-2 z-50 mx-auto max-w-lg">
    <div :class="personalAccessNotice && 'pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-slate-950 shadow-lg'">
      <p role="status">{{ personalAccessNotice }}</p>
      <button v-if="personalAccessNeedsLogin" type="button" class="rounded bg-red-700 px-3 py-2 text-white" @click="renewSession">
        Volver a iniciar sesión
      </button>
    </div>
  </div>
  <NuxtPage />
</template>
