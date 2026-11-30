<script setup lang="ts">
import type { ChannelPendingEstimate } from '~/lib/pendingEstimate'
import { formatDuration } from '~/lib/watchload'

defineProps<{ estimate: ChannelPendingEstimate }>()

function pendingDuration(seconds: number): string {
  return seconds > 0 && seconds < 60 ? 'Menos de 1 min' : formatDuration(seconds)
}
</script>

<template>
  <details
    v-if="estimate.seconds !== null || estimate.categories.some(type => type.ratingsUnavailable)"
    class="min-w-0 rounded-md bg-slate-50 px-3 py-2 text-sm lg:col-span-2"
  >
    <summary class="cursor-pointer py-1 font-medium text-slate-800">
      Pendiente estimado en los últimos 30 días ·
      <template v-if="estimate.seconds !== null">
        {{ pendingDuration(estimate.seconds) }}<span v-if="estimate.partial"> (total parcial)</span>
      </template>
      <template v-else>
        Votos no disponibles
      </template>
    </summary>
    <dl class="mt-2 grid gap-3 border-t border-slate-200 py-3 sm:grid-cols-3">
      <div v-for="type in estimate.categories" :key="type.category" class="min-w-0">
        <dt class="font-semibold text-slate-800">{{ type.label }}</dt>
        <dd v-if="type.reference && type.seconds !== null" class="mt-1 text-slate-700">
          {{ pendingDuration(type.seconds) }} pendientes. Último vídeo visto estimado:
          <a :href="type.reference.url" class="inline-block min-h-6 min-w-6 break-words font-medium text-red-800 underline">
            {{ type.reference.title }}
          </a>
        </dd>
        <dd v-else class="mt-1 text-slate-700">
          {{ type.ratingsUnavailable ? 'Votos no disponibles. Pulsa Actualizar para reintentar.' : 'Sin referencia' }}
        </dd>
      </div>
    </dl>
  </details>
</template>
