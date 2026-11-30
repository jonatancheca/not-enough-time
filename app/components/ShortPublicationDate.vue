<script setup lang="ts">
const props = defineProps<{ publishedAt: string }>()
const published = computed(() => new Date(props.publishedAt))
const hourId = useId()
const expanded = ref(false)

function showOnHover(event: PointerEvent) {
  if (event.pointerType !== 'touch') expanded.value = true
}

function showOnKeyboardFocus(event: FocusEvent) {
  if ((event.currentTarget as HTMLButtonElement).matches(':focus-visible')) expanded.value = true
}

function leaveDate(event: PointerEvent) {
  if (event.pointerType !== 'touch' && !(event.currentTarget as HTMLElement).matches(':focus-within')) {
    expanded.value = false
  }
}
</script>

<template>
  <span class="inline-flex items-baseline gap-1 whitespace-nowrap" @pointerleave="leaveDate">
    <button
      type="button" class="min-h-6 underline decoration-dotted underline-offset-2"
      :aria-expanded="expanded" :aria-controls="hourId" :aria-describedby="expanded ? hourId : undefined"
      @pointerenter="showOnHover" @focus="showOnKeyboardFocus" @blur="expanded = false"
      @click="expanded = !expanded" @keydown.esc="expanded = false"
    >
      <span class="sr-only">Hora de publicación del </span><time :datetime="publishedAt">{{ published.toLocaleDateString('es-ES') }}</time>
    </button>
    <span :id="hourId" :class="{ invisible: !expanded }">
      {{ published.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false }) }}
    </span>
  </span>
</template>
