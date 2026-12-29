<script setup lang="ts">
import { APP_STORAGE_PREFIX } from '~/lib/contentPreferences'

const props = defineProps<{ storageKey: string, compact?: boolean }>()
const openInYouTube = defineModel<boolean>({ required: true })
const hint = useId()
const key = APP_STORAGE_PREFIX + props.storageKey

onMounted(() => {
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'youtube' || saved === 'here') openInYouTube.value = saved === 'youtube'
  } catch { /* Se usa el destino inicial si el almacenamiento no está disponible. */ }
})

function changeDestination() {
  const next = !openInYouTube.value
  openInYouTube.value = next
  try {
    localStorage.setItem(key, next ? 'youtube' : 'here')
  } catch { /* La elección sigue activa para esta visita. */ }
}
</script>

<template>
  <div>
    <button
      type="button" class="min-h-11 whitespace-nowrap rounded-md border border-slate-300 px-3 text-sm font-semibold max-[360px]:px-2 max-[360px]:text-xs hover:bg-slate-100 sm:px-4"
      :class="{ 'max-[379px]:whitespace-normal': compact }"
      :aria-describedby="hint" @click="changeDestination"
    >
      {{ openInYouTube ? 'Abrir en YouTube' : 'Abrir aquí' }}
    </button>
    <span :id="hint" class="sr-only">Destino de reproducción actual. Pulsa para cambiarlo.</span>
  </div>
</template>
