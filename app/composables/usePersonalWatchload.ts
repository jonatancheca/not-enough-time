import type { CatalogSelection, CatalogVideo, HiddenReason } from '~/lib/videoCatalog'
import type { PlaybackHistory } from '~/lib/playbackPositions'
import type { PodcastPlaylist } from '~/lib/podcasts'
import { YouTubeSyncError, type YouTubeSyncState } from '~/lib/youtubeSync'
import { createChannelContentRule, getChannelContentRule, type ChannelContentRule, type ChannelRuleField } from '~/lib/contentRules'
import { requestPersonalVoteToken } from '~/lib/personalVote'
import { PersonalAccessExpired, personalAccessSucceeded, personalRequest, personalWrite, restorePersonalWrites, type AccessProfile } from '~/lib/personalAccess'
import { watchloadData } from '~/lib/watchloadData'
import type { VerticalProgress } from '~/lib/verticalQueue'
import type { YouTubeAuthStatus } from '~/lib/youtubeAuth'
import type { PersonalDashboard, ShortPublication } from '../../shared/personal'

// Client-side navigation can open the dashboard while the player is still saving.
let saveQueue: Promise<unknown> = Promise.resolve()
export const waitForPersonalSaves = () => saveQueue

export function usePersonalWatchload(catalogOnly = false) {
  const session = ref<AccessProfile>({ status: 'disconnected', accountId: null, generation: null, profileKey: '' })
  const status = ref<YouTubeAuthStatus>('disconnected')
  const authError = ref<string | null>(null)
  const linkConflict = ref(false)
  const error = ref<YouTubeSyncError | null>(null)
  const syncState = shallowRef<YouTubeSyncState | null>(null)
  const settings = ref<PersonalDashboard['settings'] | null>(null)
  const hiddenVideoIds = computed(() => new Set(settings.value?.hiddenVideoIds ?? []))
  const discardedVideoIds = computed(() => new Set(settings.value?.discardedVideoIds ?? []))
  const loading = ref(false)
  const sessionChecked = ref(false)
  const startupState = computed(() => {
    if (syncState.value?.snapshot) return 'ready'
    if (loading.value) return 'loading'
    if (error.value && (!sessionChecked.value || status.value === 'connected')) return 'error'
    return sessionChecked.value ? 'ready' : 'loading'
  })
  let disposed = false

  const headers = () => ({ 'x-net-generation': session.value.generation ?? '' })
  async function inspect(restore = false) {
    let result = await personalRequest<AccessProfile>('session')
    if (restore && await restorePersonalWrites(result)) result = await personalRequest<AccessProfile>('session')
    personalAccessSucceeded(result)
    sessionChecked.value = true
    if (session.value.generation !== result.generation) {
      settings.value = null
      syncState.value = null
    }
    session.value = result
    status.value = result.status
    if (status.value !== 'connected') {
      settings.value = null
      syncState.value = null
    }
  }

  async function dashboard(force = false) {
    if (loading.value) return
    loading.value = true
    if (force) authError.value = null
    error.value = null
    try {
      await saveQueue
      const previous = session.value
      try {
        await inspect(true)
      } catch (cause) {
        if (force && !catalogOnly && previous.status === 'connected' && cause instanceof PersonalAccessExpired) {
          await personalWrite('refresh', previous)
        }
        throw cause
      }
      if (status.value !== 'connected' || !session.value.accountId || catalogOnly) return
      const result = force
        ? await personalWrite<PersonalDashboard>('refresh', session.value)
        : await personalRequest<PersonalDashboard>('dashboard', { headers: headers() })
      if (disposed) return
      settings.value = result.settings
      error.value = result.error ? new YouTubeSyncError(result.error.message, result.error) : null
      syncState.value = {
        accountId: result.settings.preferences.accountId, snapshot: result.snapshot, status: result.status,
        stale: result.status === 'stale', partial: result.status === 'partial', refreshing: false, error: error.value
      }
    } catch (cause) {
      if (cause instanceof PersonalAccessExpired) {
        error.value = new YouTubeSyncError(cause.message, { kind: 'network' })
        return
      }
      authError.value = 'No se pudieron cargar los datos de YouTube. Vuelve a intentarlo.'
      error.value = new YouTubeSyncError(authError.value, { kind: 'network' })
      if (sessionChecked.value) await inspect().catch(() => {})
    } finally {
      loading.value = false
    }
  }

  async function connect() {
    linkConflict.value = false
    authError.value = null
    try {
      const result = await personalWrite<{ url: string }>('connect', session.value)
      window.location.assign(result.url)
    } catch (cause) {
      if (!(cause instanceof PersonalAccessExpired)) authError.value = 'No se pudo iniciar la autorización de Google.'
    }
  }
  async function disconnectAccount() {
    try {
      await saveQueue
      await personalWrite('disconnect', session.value)
      await inspect()
      error.value = null
    } catch (cause) {
      if (!(cause instanceof PersonalAccessExpired)) authError.value = 'No se pudo desconectar YouTube. Vuelve a intentarlo.'
    }
  }

  function save<T = unknown>(action: 'ranking-order' | 'minutes' | 'progress' | 'reset-progress' | 'position' | 'rule' | 'undo-new-exclusion' | 'liked' | 'hidden-video' | 'undo-discard' | 'invalidate-catalog-lists', body: Record<string, unknown>, interactive = true) {
    const active = session.value
    const saved = saveQueue.then(() => personalWrite<T>(action, active, body, interactive))
    saveQueue = saved.catch((cause) => {
      if (!catalogOnly && !(cause instanceof PersonalAccessExpired) && action !== 'reset-progress') {
        error.value = new YouTubeSyncError('No se pudo guardar el cambio en el servidor. Pulsa Actualizar y vuelve a intentarlo.', { kind: 'network' })
      }
    })
    return saved
  }

  async function updateRule(channel: string, field: ChannelRuleField, value: boolean) {
    const generation = session.value.generation
    const { wasNew, ...rule } = await save<ChannelContentRule & { wasNew: boolean }>('rule', { channel, field, value })
    const profile = settings.value
    if (!profile || disposed || session.value.generation !== generation) return
    profile.preferences.channelRules[channel] = rule
    return wasNew
  }

  async function restoreNewChannel(channel: string) {
    const generation = session.value.generation
    const { rule } = await save<{ rule: ChannelContentRule | null }>('undo-new-exclusion', { channel })
    const profile = settings.value
    if (!profile || disposed || session.value.generation !== generation) return
    if (rule) profile.preferences.channelRules[channel] = rule
    else Reflect.deleteProperty(profile.preferences.channelRules, channel)
  }

  onMounted(() => {
    const issue = new URLSearchParams(window.location.search).get('youtube')
    if (issue === 'linked') linkConflict.value = true
    else if (issue) authError.value = issue === 'account' ? 'Selecciona la misma cuenta de YouTube.' : 'Google no concedió el acceso.'
    void dashboard()
  })
  onScopeDispose(() => {
    disposed = true
  })

  type HiddenSettings = Pick<PersonalDashboard['settings'], 'hiddenVideoIds' | 'discardedVideoIds'>
  function applyHiddenSettings(result: HiddenSettings, generation: string | null) {
    if (disposed || !settings.value || session.value.generation !== generation) return
    settings.value.hiddenVideoIds = result.hiddenVideoIds
    settings.value.discardedVideoIds = result.discardedVideoIds
  }

  return {
    personal: true,
    accessEmail: computed(() => session.value.accessEmail),
    readPositions: async () => {
      await saveQueue
      return personalRequest<PlaybackHistory>('positions', { headers: { ...headers(), 'x-net-position-dates': '1' }, signal: AbortSignal.timeout(6000) }, false)
    },
    writePosition: (id: string, seconds: number) => save('position', { id, seconds }, false),
    invalidateCatalogLists: () => save('invalidate-catalog-lists', {}),
    catalogPage: (cursor: string | null, selection?: CatalogSelection) => personalRequest<{ videos: CatalogVideo[], next: string | null }>('videos', {
      method: 'POST', headers: headers(), body: { cursor, selection }
    }),
    podcastPlaylist: (options?: { signal?: AbortSignal }) => personalRequest<{ playlist: PodcastPlaylist | null }>('podcasts', {
      headers: headers(), signal: options?.signal
    }).then(({ playlist }) => playlist),
    startupState,
    profile: settings,
    accountId: computed(() => catalogOnly ? session.value.accountId : settings.value?.preferences.accountId ?? null),
    auth: { status, error: authError, linkConflict, connect, reauthorize: connect, getAccessToken: () => null },
    async requestVoteToken(signal: AbortSignal, showConsentLink: (url: string) => void) {
      const owner = catalogOnly ? session.value.accountId : settings.value?.preferences.accountId
      const active = await personalRequest<AccessProfile>('session', { signal })
      signal.throwIfAborted()
      if (!owner || owner !== active.accountId || active.status !== 'connected' || !active.generation) {
        throw new Error('La conexión de YouTube ha cambiado. Actualiza la página y vuelve a intentarlo.')
      }
      personalAccessSucceeded(active)
      session.value = active
      try {
        return await requestPersonalVoteToken(active.generation, signal, showConsentLink)
      } catch (cause) {
        if ((cause as { statusCode?: number })?.statusCode === 409) {
          throw new Error('La conexión de YouTube ha cambiado. Vuelve a iniciar la acción para autorizarla.', { cause })
        }
        throw cause
      }
    },
    voteClientId: computed(() => session.value.clientId ?? ''),
    channelRule: (id: string) => settings.value ? getChannelContentRule(settings.value.preferences, id) : createChannelContentRule(),
    clearAllLocalData: disconnectAccount, disconnectAccount,
    data: computed(() => watchloadData(syncState.value?.snapshot, settings.value?.preferences ?? null, settings.value?.progress ?? null, hiddenVideoIds.value, discardedVideoIds.value)),
    error, failedChannelIds: computed(() => syncState.value?.snapshot?.failedChannelIds ?? []),
    identityLoading: loading, mockMode: false, refreshing: loading, refresh: () => dashboard(true), syncState,
    setCachedVideoLike: (_owner: string, id: string, likedAt: string | null, restore = false) =>
      save('liked', { id, likedAt, ...(restore && { restore }) }),
    rankingByName: computed(() => settings.value?.rankingByName ?? false),
    async setRankingByName(byName: boolean) {
      const generation = session.value.generation
      await save('ranking-order', { byName })
      if (!disposed && settings.value && session.value.generation === generation) settings.value.rankingByName = byName
    },
    capacityMinutes: computed(() => settings.value?.minutes ?? null),
    async saveMinutes(minutes: number | null) {
      const generation = session.value.generation
      await save('minutes', { minutes })
      if (!disposed && settings.value && session.value.generation === generation) settings.value.minutes = minutes
    },
    saveProgress: (progress: VerticalProgress, interactive = false) => save('progress', { ...progress }, interactive),
    async resetProgress({ id, publishedAt }: ShortPublication) {
      const generation = session.value.generation
      const progress = await save<VerticalProgress>('reset-progress', { id, publishedAt })
      if (!disposed && settings.value && session.value.generation === generation) settings.value.progress = progress
      return progress
    },
    hiddenVideoIds,
    async setVideoHidden(id: string, hidden: boolean, playlist = false) {
      const generation = session.value.generation
      const result = await save<HiddenSettings & { previous: HiddenReason | null }>('hidden-video', { id, hidden, ...(playlist && { playlist }) })
      applyHiddenSettings(result, generation)
      return result.previous
    },
    async undoVideoDiscard(id: string, previous: HiddenReason | null) {
      const generation = session.value.generation
      const result = await save<HiddenSettings>('undo-discard', { id, previous })
      applyHiddenSettings(result, generation)
    },
    restoreNewChannel, updateRule
  }
}
