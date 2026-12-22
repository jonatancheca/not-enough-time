<script setup lang="ts">
import { Monitor, Moon, Sun } from '@lucide/vue'
import { applyTheme, themeStorageKey, type ThemePreference } from '~/lib/themePreference'

const theme = useState<ThemePreference>('theme-preference', () => 'system')
const options = [
  { value: 'system', label: 'Sistema', icon: Monitor },
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Oscuro', icon: Moon }
] as const

function choose(value: ThemePreference) {
  theme.value = applyTheme(value)
  try {
    if (value === 'system') localStorage.removeItem(themeStorageKey)
    else localStorage.setItem(themeStorageKey, value)
  } catch { /* The choice still applies while this page is open. */ }
}
</script>

<template>
  <div role="group" aria-label="Tema" class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm font-semibold">
    <button
      v-for="option in options" :key="option.value" type="button" :aria-pressed="theme === option.value"
      class="flex min-h-11 items-center justify-center gap-2 rounded-md"
      :class="theme === option.value ? 'bg-white text-red-700 shadow-sm' : 'text-slate-600 hover:bg-white'"
      @click="choose(option.value)"
    >
      <component :is="option.icon" class="hidden size-4 min-[400px]:block" aria-hidden="true" />
      {{ option.label }}
    </button>
  </div>
</template>
