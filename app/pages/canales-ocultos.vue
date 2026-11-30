<script setup lang="ts">
import { ArrowLeft, RotateCcw, TvMinimalPlay } from '@lucide/vue'
import { includesCategory } from '~/lib/contentRules'

useSeoMeta({ title: 'Canales ocultos · Mis Shorts' })

const { startupState, auth, syncState, refresh, refreshing, mockMode, error, channelRule, updateRule } = useYoutubeWatchload(true)
const saving = ref('')
const notice = ref('')
const saveError = ref('')
const list = ref<HTMLUListElement | null>(null)
const heading = ref<HTMLHeadingElement | null>(null)
const connected = computed(() => mockMode || auth.status.value === 'connected')
const hiddenChannels = computed(() => (syncState.value?.snapshot?.subscriptions ?? [])
  .filter((channel) => !includesCategory(channelRule(channel.id), 'short'))
  .sort((a, b) => a.title.localeCompare(b.title, 'es')))

async function restore(id: string, title: string) {
  if (saving.value || refreshing.value) return
  const excluded = channelRule(id).excluded
  const index = hiddenChannels.value.findIndex((channel) => channel.id === id)
  saving.value = id
  notice.value = ''
  saveError.value = ''
  try {
    await updateRule(id, excluded ? 'excluded' : 'short', !excluded)
    notice.value = excluded ? `Canal ${title} incluido.` : `Shorts de ${title} incluidos.`
    saving.value = ''
    await nextTick()
    const buttons = list.value?.querySelectorAll('button')
    const target = buttons?.[Math.min(index, buttons.length - 1)] ?? heading.value
    target?.focus({ preventScroll: true })
  } catch {
    saveError.value = 'No se ha podido guardar la preferencia del canal. Vuelve a intentarlo.'
  } finally {
    saving.value = ''
  }
}
</script>

<template>
  <WatchloadStartup v-if="startupState !== 'ready'" :error="startupState === 'error' ? error?.message : undefined" @retry="refresh" />
  <main v-else class="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 text-slate-800 sm:px-6">
    <NuxtLink to="/shorts/" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700 underline underline-offset-4">
      <ArrowLeft class="size-4" aria-hidden="true" /> Volver a Mis Shorts
    </NuxtLink>
    <h1 ref="heading" tabindex="-1" class="text-3xl font-semibold text-slate-950">Canales ocultos</h1>
    <p v-if="!connected">Conecta tu cuenta en Mis Shorts para consultar tus canales.</p>
    <ul v-else-if="hiddenChannels.length" ref="list" class="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-soft">
      <li v-for="channel in hiddenChannels" :key="channel.id" class="flex flex-wrap items-center justify-between gap-3 p-4">
        <div class="flex min-w-0 items-center gap-3">
          <img v-if="channel.avatarUrl" :src="channel.avatarUrl" alt="" width="40" height="40" loading="lazy" class="size-10 shrink-0 rounded-full object-cover">
          <TvMinimalPlay v-else class="size-6 shrink-0 text-slate-500" aria-hidden="true" />
          <span class="min-w-0 break-words font-semibold">{{ channel.title }}</span>
        </div>
        <button
          type="button" class="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60"
          :aria-label="channelRule(channel.id).excluded ? `Volver a incluir canal ${channel.title}` : `Volver a ver Shorts de ${channel.title}`"
          :disabled="!!saving || refreshing" @click="restore(channel.id, channel.title)"
        >
          <RotateCcw class="size-4 shrink-0" aria-hidden="true" />
          {{ channelRule(channel.id).excluded ? 'Volver a incluir canal' : 'Volver a ver Shorts' }}
        </button>
      </li>
    </ul>
    <p v-else class="rounded-xl border border-slate-200 bg-white p-5">No hay canales ocultos en Mis Shorts.</p>
    <p v-if="saveError" role="alert" class="text-sm text-red-800">{{ saveError }}</p>
    <p role="status" class="text-sm text-slate-600">{{ notice }}</p>
  </main>
</template>
