<script setup lang="ts">
import { Moon, Sun } from '@lucide/vue'
import { applyTheme, themeStorageKey, type ThemePreference } from '~/lib/themePreference'

const theme = useState<ThemePreference>('theme-preference', () => 'system')

function toggleTheme() {
  const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const current = theme.value === 'system' ? system : theme.value
  const next = current === 'light' ? 'dark' : 'light'
  theme.value = applyTheme(next === system ? 'system' : next)
  try {
    if (theme.value === 'system') localStorage.removeItem(themeStorageKey)
    else localStorage.setItem(themeStorageKey, theme.value)
  } catch { /* The choice still applies while this page is open. */ }
}
</script>

<template>
  <button
    type="button" class="theme-toggle grid size-11 place-items-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
    @click="toggleTheme"
  >
    <span class="theme-to-dark">
      <Moon class="size-5" aria-hidden="true" />
      <span class="sr-only">Cambiar a tema oscuro</span>
    </span>
    <span class="theme-to-light">
      <Sun class="size-5" aria-hidden="true" />
      <span class="sr-only">Cambiar a tema claro</span>
    </span>
  </button>
</template>

<style>
.theme-to-dark { display: var(--to-dark, block); }
.theme-to-light { display: var(--to-light, none); }

:root[data-theme='dark'] .theme-toggle {
  --to-dark: none;
  --to-light: block;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .theme-toggle {
    --to-dark: none;
    --to-light: block;
  }
}
</style>
