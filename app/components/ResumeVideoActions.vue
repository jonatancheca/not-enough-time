<script setup lang="ts">
import { CircleX, Clock3, EllipsisVertical, ThumbsUp } from '@lucide/vue'
import type { CatalogVideo } from '~/lib/videoCatalog'

type Action = 'like' | 'discard' | 'watchLater'
const props = defineProps<{ video: CatalogVideo, disabled: boolean }>()
const emit = defineEmits<{ select: [action: Action, video: CatalogVideo] }>()
const dialog = useTemplateRef('dialog')
const titleId = useId()
const descriptionId = useId()

function select(action: Action) {
  dialog.value?.close()
  emit('select', action, props.video)
}
</script>

<template>
  <button
    type="button" class="grid size-11 shrink-0 place-items-center rounded-md border border-slate-300 hover:bg-slate-100 disabled:opacity-50"
    :disabled="disabled" aria-haspopup="dialog" :aria-label="'Acciones de vídeo · ' + video.title"
    title="Acciones de vídeo" @click="dialog?.showModal()"
  >
    <EllipsisVertical class="size-5" aria-hidden="true" />
  </button>
  <dialog
    ref="dialog" :aria-labelledby="titleId" :aria-describedby="descriptionId"
    class="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60"
  >
    <h2 :id="titleId" class="text-lg font-bold">¿Qué quieres hacer?</h2>
    <p :id="descriptionId" class="mt-1 break-words text-sm text-slate-600">{{ video.title }}</p>
    <div class="mt-4 grid gap-1 font-semibold">
      <button type="button" @click="select('like')">
        <ThumbsUp class="size-5" aria-hidden="true" /> Me gusta
      </button>
      <button type="button" @click="select('discard')">
        <CircleX class="size-5" aria-hidden="true" /> No quiero verlo
      </button>
      <button type="button" @click="select('watchLater')">
        <Clock3 class="size-5" aria-hidden="true" /> {{ video.inWatchLater ? '− Watch later' : '+ Watch later' }}
      </button>
      <button type="button" autofocus class="mt-2 justify-center border border-slate-300" @click="dialog?.close()">Cancelar</button>
    </div>
  </dialog>
</template>

<style scoped>
dialog button {
  @apply flex min-h-11 items-center gap-3 rounded-md px-3 hover:bg-slate-100;
}
</style>
