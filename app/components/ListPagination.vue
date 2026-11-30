<script setup lang="ts">
import { formatInteger } from '~/lib/watchload'

defineProps<{
  label: string
  page: number
  pageCount: number
  silent?: boolean
}>()

const emit = defineEmits<{ change: [page: number] }>()
</script>

<template>
  <nav v-if="pageCount > 1" :aria-label="label" class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      class="h-10 rounded-md border border-slate-300 px-3 text-sm font-semibold enabled:hover:bg-slate-50 disabled:opacity-50"
      :disabled="page === 1"
      @click="emit('change', page - 1)"
    >
      Anterior
    </button>
    <span :role="silent ? undefined : 'status'" class="text-sm text-slate-700">Página {{ formatInteger(page) }} de {{ formatInteger(pageCount) }}</span>
    <button
      type="button"
      class="h-10 rounded-md border border-slate-300 px-3 text-sm font-semibold enabled:hover:bg-slate-50 disabled:opacity-50"
      :disabled="page === pageCount"
      @click="emit('change', page + 1)"
    >
      Siguiente
    </button>
  </nav>
</template>
