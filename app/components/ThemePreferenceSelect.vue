<script setup lang="ts">
import { applyTheme, themeStorageKey, type ThemePreference } from '~/lib/themePreference'

const theme = useState<ThemePreference>('theme-preference', () => 'system')

function setTheme(event: Event) {
  const value = (event.target as HTMLSelectElement).value as ThemePreference
  theme.value = applyTheme(value)
  try {
    if (value === 'system') localStorage.removeItem(themeStorageKey)
    else localStorage.setItem(themeStorageKey, value)
  } catch { /* The choice still applies while this page is open. */ }
}
</script>

<template>
  <label class="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700">
    Tema
    <select :value="theme" class="h-10 rounded-md border border-slate-300 bg-white px-2 text-slate-950" @change="setTheme">
      <option value="system">Sistema</option>
      <option value="light">Claro</option>
      <option value="dark">Oscuro</option>
    </select>
  </label>
</template>
