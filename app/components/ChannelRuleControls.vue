<script setup lang="ts">
import { CircleX, RotateCcw } from '@lucide/vue'
import { CONTENT_CATEGORIES, showsAllCategories, type ChannelContentRule, type ChannelRuleField } from '~/lib/contentRules'

defineProps<{ channelTitle: string, rule: ChannelContentRule, confirmAll?: boolean }>()
const emit = defineEmits<{ ruleChange: [field: ChannelRuleField, value: boolean] }>()
</script>

<template>
  <fieldset class="grid min-w-0 grid-cols-2 gap-2 text-sm md:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
    <legend class="sr-only">Qué ver de {{ channelTitle }}</legend>
    <button
      v-if="confirmAll" type="button"
      class="col-span-2 inline-flex min-h-11 items-center justify-center rounded-md border border-slate-300 px-2 font-semibold text-slate-700 hover:bg-slate-50 md:col-span-1"
      :aria-label="`Confirmar ver todos los formatos de ${channelTitle}`"
      @click="emit('ruleChange', 'all', true)"
    >
      Confirmar ver todos
    </button>
    <label v-else class="col-span-2 flex min-w-0 md:col-span-1 items-center gap-2 rounded-md border border-slate-200 p-3 text-slate-700">
      <input
        type="checkbox" class="size-6 shrink-0 accent-red-600"
        :aria-label="`Ver todos los formatos de ${channelTitle}`"
        :checked="showsAllCategories(rule)" :disabled="rule.excluded"
        @click="showsAllCategories(rule) && $event.preventDefault()" @change="emit('ruleChange', 'all', true)"
      >
      Ver todos
    </label>
    <label
      v-for="category in CONTENT_CATEGORIES" :key="category.key"
      class="flex min-w-0 items-center gap-1.5 rounded-md border border-slate-200 px-2 py-3 text-slate-700 sm:gap-2 sm:px-3"
    >
      <input
        type="checkbox" class="size-6 shrink-0 accent-red-600"
        :aria-label="`Ver ${category.label.toLowerCase()} de ${channelTitle}`"
        :checked="rule.selectedCategories[category.key]" :disabled="rule.excluded"
        @change="emit('ruleChange', category.key, ($event.target as HTMLInputElement).checked)"
      >
      {{ category.label }}
    </label>
    <button
      type="button" class="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-slate-300 px-2 sm:px-3 font-semibold text-slate-700 hover:bg-slate-50"
      :aria-label="`${rule.excluded ? 'Volver a incluir canal' : 'Excluir canal'} ${channelTitle}`"
      @click="emit('ruleChange', 'excluded', !rule.excluded)"
    >
      <component :is="rule.excluded ? RotateCcw : CircleX" class="size-4 shrink-0" aria-hidden="true" />
      {{ rule.excluded ? 'Volver a incluir canal' : 'Excluir canal' }}
    </button>
  </fieldset>
</template>
