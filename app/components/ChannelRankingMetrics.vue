<script setup lang="ts">
import { Info } from '@lucide/vue'
import { computed, ref, useId } from 'vue'
import type { ChannelPendingEstimate } from '~/lib/pendingEstimate'
import { formatDuration, formatInteger } from '~/lib/watchload'

const props = defineProps<{
  publishedHours: string
  monthShare: string
  estimate?: ChannelPendingEstimate
}>()
const visibleEstimate = computed(() => {
  const estimate = props.estimate
  if (!estimate) return undefined
  const hasDetails = estimate.seconds !== null || estimate.categories.some((type) => type.ratingsUnavailable)
  return hasDetails ? estimate : undefined
})
const expanded = ref(false)
const tooltipDismissed = ref(false)
const panelId = useId()
const tooltipId = useId()
const hoursTooltipId = useId()
const hoursExpanded = ref(false)

function prepareHoursTooltip(event: Event) {
  const tooltip = event.currentTarget as HTMLElement
  if (tooltip.popover !== 'hint') tooltip.popover = 'auto'
}

function pendingDuration(seconds: number): string {
  return seconds > 0 && seconds < 60 ? 'Menos de 1 min' : formatDuration(seconds)
}
</script>

<template>
  <div class="flex items-center gap-2 sm:justify-end">
    <span
      v-if="visibleEstimate" class="group/estimate relative inline-flex shrink-0"
      @pointerenter="tooltipDismissed = false"
      @keydown.esc="tooltipDismissed = true"
    >
      <button
        type="button" :aria-labelledby="tooltipId" :aria-controls="panelId" :aria-expanded="expanded"
        class="grid size-8 place-items-center rounded-md"
        :class="expanded ? 'bg-red-100 text-red-800 ring-1 ring-inset ring-red-300' : 'text-slate-600 hover:bg-slate-100'"
        @focus="tooltipDismissed = false"
        @click="expanded = !expanded; tooltipDismissed = true"
      >
        <Info class="size-5" aria-hidden="true" />
      </button>
      <span
        :id="tooltipId" role="tooltip"
        class="invisible absolute left-0 top-full z-10 w-max pt-1 sm:left-auto sm:right-0"
        :class="{ 'group-hover/estimate:visible group-focus-within/estimate:visible': !tooltipDismissed }"
      >
        <span class="block rounded bg-slate-900 px-2 py-1 text-xs text-white">Detalles estimación</span>
      </span>
    </span>
    <button
      type="button" :interestfor="hoursTooltipId" :popovertarget="hoursTooltipId" popovertargetaction="show"
      :aria-expanded="hoursExpanded" :aria-controls="hoursTooltipId"
      class="min-h-8 rounded text-xl font-semibold text-slate-950 underline decoration-dotted decoration-slate-300 underline-offset-4"
    >
      {{ publishedHours }}
    </button>
    <div
      :id="hoursTooltipId" role="tooltip" popover="hint"
      class="hours-tooltip w-56 max-w-[90vw] rounded-md bg-slate-900 px-3 py-2 text-sm text-white shadow-soft"
      @beforetoggle="prepareHoursTooltip"
      @toggle="hoursExpanded = ($event as ToggleEvent).newState === 'open'"
    >
      <p>{{ monthShare }} del tiempo publicado entre tus canales</p>
      <p v-if="estimate && estimate.watchedPercent !== null" class="mt-1">
        {{ formatInteger(estimate.watchedPercent) }} % visto estimado del canal
      </p>
      <p v-else class="mt-1">Sin estimación</p>
    </div>
  </div>
  <slot />
  <div
    v-if="visibleEstimate" :id="panelId" :hidden="!expanded"
    class="min-w-0 rounded-md bg-slate-50 px-3 py-2 text-sm sm:col-span-2"
  >
    <p class="py-1 font-medium text-slate-800">
      Pendiente estimado en los últimos 30 días ·
      <template v-if="visibleEstimate.seconds !== null">
        {{ pendingDuration(visibleEstimate.seconds) }}<span v-if="visibleEstimate.partial"> (total parcial)</span>
      </template>
      <template v-else>
        Votos no disponibles
      </template>
    </p>
    <dl class="mt-2 grid gap-3 border-t border-slate-200 py-3 sm:grid-cols-3">
      <div v-for="type in visibleEstimate.categories" :key="type.category" class="min-w-0">
        <dt class="font-semibold text-slate-800">{{ type.label }}</dt>
        <dd v-if="type.shortCutoff && type.seconds !== null" class="mt-1 text-slate-700">
          {{ pendingDuration(type.seconds) }} pendientes. Shorts vistos hasta el
          <time :datetime="type.shortCutoff.publishedAt">{{ new Date(type.shortCutoff.publishedAt).toLocaleString('es-ES') }}</time>.
        </dd>
        <dd v-else-if="type.reference && type.seconds !== null" class="mt-1 text-slate-700">
          {{ pendingDuration(type.seconds) }} pendientes. Último vídeo visto estimado:
          <a :href="type.reference.url" class="inline-block min-h-6 min-w-6 break-words font-medium text-red-800 underline">
            {{ type.reference.title }}
          </a>
        </dd>
        <dd v-else-if="type.seconds === 0" class="mt-1 text-slate-700">0 min pendientes. Todos descartados.</dd>
        <dd v-else class="mt-1 text-slate-700">
          {{ type.ratingsUnavailable ? 'Votos no disponibles. Pulsa Actualizar para reintentar.' : 'Sin referencia' }}
        </dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
@supports (position-area: bottom span-right) {
  .hours-tooltip {
    inset: auto;
    margin: 0;
    position-area: bottom span-right;
    justify-self: start;
    position-try-fallbacks: flip-block, flip-inline;
  }

  @media (min-width: 640px) {
    .hours-tooltip {
      position-area: bottom span-left;
      justify-self: end;
    }
  }
}

@supports not selector(:popover-open) {
  .hours-tooltip:not(.\:popover-open) {
    display: none;
  }
}
</style>
