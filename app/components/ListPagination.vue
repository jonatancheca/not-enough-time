<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { formatInteger } from '~/lib/watchload'

defineProps<{
  label: string
  page: number
  pageCount: number
  silent?: boolean
  compact?: boolean
}>()

const emit = defineEmits<{ change: [page: number] }>()
</script>

<template>
  <nav v-if="pageCount > 1" :aria-label="label" class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      class="h-10 rounded-md border border-slate-300 px-3 text-sm font-semibold enabled:hover:bg-slate-50 disabled:opacity-50"
      :class="{ 'max-sm:w-10 max-sm:px-0': compact }"
      :disabled="page === 1"
      @click="emit('change', page - 1)"
    >
      <ChevronLeft v-if="compact" aria-hidden="true" class="mx-auto size-4 sm:hidden" />
      <span :class="{ 'max-sm:sr-only': compact }">Anterior</span>
    </button>
    <span :role="silent ? undefined : 'status'" class="whitespace-nowrap text-sm text-slate-700">
      <span :class="{ 'max-sm:sr-only': compact }">Página {{ formatInteger(page) }} de {{ formatInteger(pageCount) }}</span>
      <span v-if="compact" aria-hidden="true" class="sm:hidden">{{ formatInteger(page) }}/{{ formatInteger(pageCount) }}</span>
    </span>
    <button
      type="button"
      class="h-10 rounded-md border border-slate-300 px-3 text-sm font-semibold enabled:hover:bg-slate-50 disabled:opacity-50"
      :class="{ 'max-sm:w-10 max-sm:px-0': compact }"
      :disabled="page === pageCount"
      @click="emit('change', page + 1)"
    >
      <ChevronRight v-if="compact" aria-hidden="true" class="mx-auto size-4 sm:hidden" />
      <span :class="{ 'max-sm:sr-only': compact }">Siguiente</span>
    </button>
  </nav>
</template>
