<script setup lang="ts">
import { LogOut } from '@lucide/vue'
import type { StateNoticeContent } from '~/components/StateNotice.vue'

useSeoMeta({ title: 'Configuración · Not Enough Time' })
const { accessEmail, auth, data, disconnectAccount, error, failedChannelIds, mockMode, personal, refresh,
  refreshing, startupState, syncState } = useYoutubeWatchload(true)
const { status, error: authError } = auth
const showHelp = ref(false)
const disconnecting = ref(false)
const partial = computed<StateNoticeContent | null>(() => {
  if (!syncState.value?.partial) return null
  const failed = new Set(failedChannelIds.value)
  const names = data.value?.subscriptions.filter(({ id }) => failed.has(id)).map(({ title }) => title)
  return {
    title: 'Resultado parcial',
    tone: 'amber',
    detail: names?.length
      ? 'Canales pendientes de actualizar: ' + names.join(', ') + '. El resto de datos sigue disponible.'
      : 'Faltan algunos canales. El resto de datos sigue disponible.'
  }
})

async function disconnect() {
  disconnecting.value = true
  try {
    await disconnectAccount()
    showHelp.value = false
  } finally {
    disconnecting.value = false
  }
}
</script>

<template>
  <main class="mx-auto max-w-2xl space-y-5 px-4 py-6 text-slate-800 sm:px-6">
    <header class="flex items-center justify-between gap-2 border-b border-slate-200 pb-5">
      <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">Configuración</h1>
      <BackToDashboardLink />
    </header>
    <section v-if="accessEmail" class="rounded-lg border border-slate-200 bg-white p-4 shadow-soft">
      <div class="flex items-center gap-3">
        <ProfileAvatar :email="accessEmail" class="shrink-0" />
        <div class="min-w-0">
          <h2 class="font-semibold">Cuenta de Cloudflare</h2>
          <p class="break-words text-sm text-slate-600">{{ accessEmail }}</p>
        </div>
      </div>
      <p class="mt-4 text-sm text-slate-600">Cerrar sesión afecta a todas las aplicaciones de este equipo de Cloudflare Access. YouTube seguirá vinculado.</p>
      <a href="/cdn-cgi/access/logout" class="mt-2 inline-flex min-h-11 items-center gap-2 font-semibold text-red-700 hover:underline">
        <LogOut class="size-4" aria-hidden="true" /> Cerrar sesión de Cloudflare
      </a>
    </section>
    <section class="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-soft">
      <h2 class="font-semibold">Apariencia</h2>
      <ThemePreferenceSelect />
    </section>
    <div v-if="startupState !== 'ready'" role="status">
      <p v-if="startupState === 'loading'">Cargando la cuenta…</p>
      <template v-else>
        <p>{{ error?.message }}</p>
        <button type="button" class="min-h-11 font-semibold underline" @click="refresh()">Reintentar</button>
      </template>
    </div>
    <template v-else>
      <YoutubeConnectionPanel
        v-if="!mockMode" :personal="personal" :account-id="data?.accountId ?? null" :auth-error="authError"
        :auth-status="status" :disconnecting="disconnecting" :show-help="showHelp"
        @connect="auth.connect" @reauthorize="auth.reauthorize" @disconnect="disconnect"
        @show-help="showHelp = true" @close-help="showHelp = false"
      />
      <p v-if="status === 'connected' && authError" role="alert" class="text-sm text-red-800">{{ authError }}</p>
      <section v-if="syncState && (mockMode || status === 'connected')" class="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-soft">
        <h2 class="font-semibold">Sincronización</h2>
        <StateNotice v-if="partial" :notice="partial" :refreshing="refreshing" retryable @retry="refresh()" />
        <p v-else class="text-sm text-slate-600">{{ error?.message || (refreshing ? 'Actualizando…' : syncState.stale ? 'Datos pendientes de actualizar' : 'Datos actualizados') }}</p>
      </section>
    </template>
  </main>
</template>
