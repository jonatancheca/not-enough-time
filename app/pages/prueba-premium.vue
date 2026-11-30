<script setup lang="ts">
import { computed, ref } from 'vue'

useSeoMeta({ title: 'Prueba de YouTube Premium · Not Enough Time' })

const videos = ref([
  { id: 'MFzDaBzBlL0', title: 'The Backwards Brain Bicycle · Smarter Every Day', short: false },
  { id: 'FKsghZt8bLs', title: 'Un recorrido por la Estación Espacial Internacional · NASA', short: true }
])
const position = ref(0)
const current = computed(() => videos.value[position.value]!)
const input = ref('')
const error = ref('')

function addVideo() {
  const url = URL.parse(input.value.trim())
  let id: string | null = null
  let short = false
  if (url && ['https:', 'http:'].includes(url.protocol)) {
    const path = url.pathname.replace(/\/$/, '')
    if (url.hostname === 'youtu.be') {
      id = path.slice(1)
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      if (path === '/watch') {
        id = url.searchParams.get('v')
      } else {
        const match = /^\/(shorts|embed)\/([^/]+)$/.exec(path)
        id = match?.[2] ?? null
        short = match?.[1] === 'shorts'
      }
    }
  }

  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
    error.value = 'Introduce un enlace de vídeo o Short de youtube.com o youtu.be.'
    return
  }

  const existing = videos.value.findIndex((video) => video.id === id)
  if (existing < 0) {
    videos.value.push({ id, short, title: `${short ? 'Short' : 'Vídeo'} · ${id}` })
    position.value = videos.value.length - 1
  } else {
    position.value = existing
  }
  input.value = ''
  error.value = ''
}
</script>

<template>
  <main class="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 text-slate-800 sm:px-6 sm:py-8">
    <NuxtLink to="/" class="inline-flex min-h-10 items-center text-sm font-semibold underline underline-offset-4">
      Volver a Not Enough Time
    </NuxtLink>
    <header>
      <h1 class="text-2xl font-semibold text-slate-950 sm:text-3xl">Prueba de YouTube Premium</h1>
      <p class="mt-2">
        Abre esta página en el perfil del navegador donde usas tu cuenta Premium en youtube.com.
        Pulsa reproducir dentro del vídeo.
      </p>
    </header>

    <section aria-labelledby="current-video" class="rounded-md border border-slate-200 bg-white shadow-soft">
      <h2 id="current-video" aria-live="polite" class="px-4 py-3 font-semibold">
        {{ position + 1 }} de {{ videos.length }} · {{ current.title }}
      </h2>
      <div class="flex justify-center bg-black">
        <iframe
          :key="current.id"
          :src="`https://www.youtube.com/embed/${current.id}?playsinline=1`"
          :title="`Reproductor de YouTube · ${current.title}`"
          :class="current.short ? 'aspect-[9/16] w-[min(100%,36vh)] min-w-[200px]' : 'aspect-video w-full'"
          class="min-h-[200px] border-0"
          referrerpolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowfullscreen
        />
      </div>
      <div class="flex flex-wrap items-center gap-2 p-4">
        <button type="button" class="player-button" :disabled="position === 0" @click="position--">
          Anterior
        </button>
        <button type="button" class="player-button" :disabled="position === videos.length - 1" @click="position++">
          Siguiente
        </button>
        <a
          :href="`https://www.youtube.com/watch?v=${current.id}`"
          target="_blank"
          rel="noopener"
          class="inline-flex min-h-10 items-center text-sm font-semibold text-red-700 underline underline-offset-4 sm:ml-auto"
        >Ver en YouTube<span class="sr-only"> (se abre en otra pestaña)</span></a>
      </div>
    </section>

    <form novalidate @submit.prevent="addVideo">
      <label for="video-url" class="font-semibold">Probar otro vídeo o Short</label>
      <div class="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id="video-url"
          v-model="input"
          type="url"
          placeholder="Pega un enlace de YouTube"
          autocomplete="off"
          class="min-h-11 min-w-0 flex-1 rounded-md border border-slate-400 bg-white px-3"
          :aria-invalid="Boolean(error)"
          :aria-describedby="error ? 'video-error' : undefined"
          @input="error = ''"
        >
        <button type="submit" class="min-h-11 rounded-md bg-slate-950 px-4 font-semibold text-white hover:bg-slate-800">
          Cargar vídeo
        </button>
      </div>
      <p v-if="error" id="video-error" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>
    </form>

    <section aria-labelledby="compare" class="space-y-2 border-t border-slate-200 pt-4">
      <h2 id="compare" class="text-lg font-semibold text-slate-950">Cómo comparar los anuncios</h2>
      <ol class="list-decimal space-y-1 pl-5">
        <li>Elige un vídeo en el que suelas ver publicidad. Reprodúcelo aquí con tu cuenta Premium.</li>
        <li>Abre esta página en una pestaña de incógnito sin iniciar sesión y reproduce el mismo vídeo.</li>
      </ol>
      <p>Si solo ves anuncios de YouTube en incógnito, el resultado es compatible con Premium. Si ninguna sesión muestra anuncios, la prueba es inconcluyente.</p>
      <p>Si aparecen anuncios con Premium, comprueba la cuenta activa en youtube.com y si el navegador permite las cookies de YouTube en esta página. Los patrocinios incluidos por el creador no cuentan.</p>
      <details>
        <summary class="cursor-pointer py-1 font-semibold">Firefox abre «Ver más tarde» en blanco</summary>
        <p class="mt-1">En la pestaña de esta prueba, pulsa el escudo junto a la dirección y desactiva temporalmente la protección antirrastreo solo para este sitio. Cuando se recargue, vuelve a pulsar «Ver más tarde» y comprueba si el vídeo aparece en tu lista. Puedes reactivar la protección desde el mismo escudo.</p>
      </details>
    </section>
  </main>
</template>

<style scoped>
.player-button {
  @apply inline-flex min-h-11 items-center rounded-md border border-slate-300 px-4 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50;
}
</style>
