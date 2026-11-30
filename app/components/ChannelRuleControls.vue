<script setup lang="ts">
import { CONTENT_CATEGORIES, showsAllCategories, type ChannelContentRule, type ChannelRuleField } from '~/lib/contentRules'

defineProps<{ channelTitle: string, rule: ChannelContentRule }>()
const emit = defineEmits<{ ruleChange: [field: ChannelRuleField, value: boolean] }>()
</script>

<template>
  <fieldset class="grid min-w-0 gap-2 text-sm sm:grid-cols-2 xl:grid-cols-4">
    <legend class="sr-only">Qué ver de {{ channelTitle }}</legend>
    <label class="flex min-w-0 items-center gap-2 rounded-md border border-slate-200 p-3 text-slate-700">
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
      class="flex min-w-0 items-center gap-2 rounded-md border border-slate-200 p-3 text-slate-700"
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
      type="button" class="min-h-11 justify-self-start rounded-md border border-slate-300 px-3 font-semibold text-slate-700 hover:bg-slate-50"
      :aria-label="`${rule.excluded ? 'Volver a incluir canal' : 'Excluir canal'} ${channelTitle}`"
      @click="emit('ruleChange', 'excluded', !rule.excluded)"
    >
      {{ rule.excluded ? 'Volver a incluir canal' : 'Excluir canal' }}
    </button>
  </fieldset>
</template>
