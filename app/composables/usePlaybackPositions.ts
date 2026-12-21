import type { PublishedVideo } from '~/lib/youtubeTypes'

export function usePlaybackPositions(
  owner: Ref<string | null>,
  read: () => Promise<Record<string, number>>,
  write: (id: string, seconds: number) => Promise<unknown>
) {
  const positions = shallowRef<Record<string, number>>({})
  const positionError = ref('')
  let version = 0
  let pending: Promise<void> | undefined

  async function refresh() {
    if (!owner.value) return
    const request = ++version
    try {
      const saved = await read()
      if (version === request) {
        positions.value = saved
        positionError.value = ''
      }
    } catch {
      if (version === request) positionError.value = 'No se pudieron cargar las posiciones de reproducción.'
    }
  }

  function load() {
    if (!document.hidden) pending = refresh()
  }

  watch(owner, () => {
    version++
    positions.value = {}
    positionError.value = ''
    if (import.meta.client) load()
  }, { immediate: true })
  onMounted(() => document.addEventListener('visibilitychange', load))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', load))

  async function savePosition(video: PublishedVideo, seconds: number) {
    const account = owner.value
    if (!account) return
    const next = video.durationSeconds > 0 && seconds >= video.durationSeconds * 0.95 ? 0 : seconds
    if (positions.value[video.id] === next && !positionError.value) return
    version++
    positions.value = { ...positions.value, [video.id]: next }
    try {
      await write(video.id, next)
      if (owner.value === account) positionError.value = ''
    } catch {
      if (owner.value === account) positionError.value = 'No se pudo guardar la posición de reproducción.'
    }
  }

  async function playback(video: PublishedVideo) {
    const account = owner.value
    await pending
    return {
      start: owner.value === account ? positions.value[video.id] ?? 0 : 0,
      save(seconds: number) {
        if (owner.value === account) void savePosition(video, seconds)
      }
    }
  }

  return { positions, playback, positionError }
}
